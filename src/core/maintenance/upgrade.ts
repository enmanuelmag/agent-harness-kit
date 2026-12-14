import { execFile } from 'node:child_process'
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'

import { findConfigFile } from '../config'
import { commitEnvironment, planEnvironment } from '../environment-plan'
import {
  detectPackageManager,
  getInstallCommandParts,
} from '../materializer/detect-package-manager'
import { packageRoot, pkg } from '../package-data'
import { isNewer, isValidSemver, lookupUpdate } from '../update-check'
import { withMaintenanceLock } from './plans'

import type { MaintenanceOutcome } from './operations'

const name = '@cardor/agent-harness-kit'
const registry = 'https://registry.npmjs.org/'
const execute = promisify(execFile)
const reportSchema = z.object({
  target: z.string(),
  backup: z.string().optional(),
  conflicts: z.array(z.string()),
  preserved: z.array(z.string()),
  notices: z.array(z.string()),
  providers: z.array(z.string()),
  files: z.array(z.object({ path: z.string(), action: z.enum(['create', 'update', 'remove']) })),
})

type Runner = (
  command: string,
  args: string[],
  cwd: string
) => Promise<{ stdout: string; status: number }>
const run: Runner = async (command, args, cwd) => {
  try {
    const { stdout } = await execute(command, args, {
      cwd,
      shell: false,
      windowsHide: true,
      timeout: 180_000,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        npm_config_registry: registry,
        npm_config_audit: 'false',
        npm_config_fund: 'false',
      },
    })
    return { stdout, status: 0 }
  } catch (error) {
    // Never send package manager output, registry credentials or environment to MCP.
    return { stdout: (error as { stdout?: string }).stdout ?? '', status: 1 }
  }
}

function installedVersion(root: string): string {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  if (
    manifest.name !== name ||
    typeof manifest.version !== 'string' ||
    !isValidSemver(manifest.version)
  )
    throw new Error('Cannot verify the installed AHK package.')
  return manifest.version
}

function npmCommand() {
  const bin = dirname(process.execPath)
  const cli = [
    join(bin, 'node_modules/npm/bin/npm-cli.js'),
    join(bin, '../lib/node_modules/npm/bin/npm-cli.js'),
    join(bin, '../share/nodejs/npm/bin/npm-cli.js'),
  ].find(existsSync)
  if (!cli)
    throw new Error('Cannot locate npm alongside Node. Update AHK manually and reconnect MCP.')
  return cli
}

// Only replace the installation serving this MCP session. Never install a second
// global copy based on the consuming project's lockfile.
async function install(cwd: string, root: string, latest: string, runner: Runner) {
  const target = name + '@' + latest
  const local = join(cwd, 'node_modules', name)
  const project = join(cwd, 'package.json')
  const manifest = existsSync(project) ? JSON.parse(readFileSync(project, 'utf8')) : {}
  const dev = manifest.devDependencies?.[name]
  const dependency = dev ?? manifest.dependencies?.[name]
  if (existsSync(local) && realpathSync(local) === realpathSync(root)) {
    if (
      typeof dependency !== 'string' ||
      !/^(?:[~^]?\d+(?:\.\d+){0,2}|latest|\*)$/.test(dependency)
    )
      throw new Error(
        'Linked, indirect or custom AHK dependency. Update it manually and reconnect MCP.'
      )
    const manager = detectPackageManager(cwd)
    const [command, ...args] = getInstallCommandParts(manager, target, { dev: dev !== undefined })
    if (/^\d+\.\d+\.\d+$/.test(dependency))
      args.push(manager === 'npm' ? '--save-exact' : '--exact')
    const result =
      command === 'npm'
        ? await runner(process.execPath, [npmCommand(), ...args], cwd)
        : await runner(command, args, cwd)
    if (result.status !== 0)
      throw new Error(
        'Local AHK installation failed. Inspect the dependency and lockfile before retrying.'
      )
    return local
  }
  if (dependency !== undefined || existsSync(local))
    throw new Error('Project and MCP installations differ. Reconnect using the local AHK package.')
  const dir = mkdtempSync(join(tmpdir(), 'ahk-npm-'))
  try {
    const npm = npmCommand()
    const global = await runner(process.execPath, [npm, 'root', '--global'], dir)
    const modules = global.stdout.trim()
    if (global.status || !modules || join(realpathSync(modules), name) !== realpathSync(root))
      throw new Error(
        'The active server is not an npm global installation. Update the active package manually and reconnect MCP.'
      )
    const result = await runner(
      process.execPath,
      [npm, 'install', '--global', target, '--registry=' + registry],
      dir
    )
    if (result.status)
      throw new Error(
        'Global npm installation failed. Check npm access and permissions before retrying.'
      )
    return root
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The MCP client supplies no package, version, executable, path or shell arguments. */
export async function upgradeWorkspace(
  cwd: string,
  runner: Runner = run,
  root = packageRoot
): Promise<MaintenanceOutcome> {
  const operation = 'upgrade'
  const current = pkg.version
  const fail = (code: string, message: string, data?: Record<string, unknown>) => ({
    ok: false,
    operation,
    code,
    message,
    data,
  })
  if (!findConfigFile(cwd)) return fail('not_initialized', 'Initialize the AHK project first.')
  const { latest } = await lookupUpdate()
  const data = { current, latest, restartRequired: false, installed: current as string | null }
  // A package manager can repoint a symlink before failing a later install hook.
  // Recheck the active entry, not just the originally resolved package directory.
  let active = root
  let original: string | undefined
  try {
    original = realpathSync(root)
    const local = join(cwd, 'node_modules', name)
    if (existsSync(local) && realpathSync(local) === original) active = local
    const disk = installedVersion(active)
    data.installed = disk
    if (disk !== current) {
      data.restartRequired = true
      return fail(
        'restart_required',
        'AHK changed on disk. Reconnect MCP and retry ahk.upgrade.',
        data
      )
    }
    if (latest && /^\d+\.\d+\.\d+$/.test(latest) && isNewer(latest, current)) {
      // Serialize npm writes across projects sharing this installation. The new
      // CLI takes its own project lock while applying the generation transaction.
      const installed = await withMaintenanceLock(cwd, async () => {
        const lock = join(dirname(root), '.ahk-upgrade.lock')
        const fd = openSync(lock, 'wx', 0o600)
        try {
          if (installedVersion(root) !== current)
            throw new Error('AHK changed. Reconnect MCP before retrying.')
          return await install(cwd, root, latest, runner)
        } finally {
          closeSync(fd)
          rmSync(lock, { force: true })
        }
      })
      data.restartRequired = true
      data.installed = installedVersion(installed)
      if (data.installed !== latest)
        return fail(
          'version_mismatch',
          'The installed version differs from npm latest. Reconnect MCP before retrying.',
          data
        )
      const result = await runner(
        process.execPath,
        [join(installed, 'bin/ahk.js'), 'upgrade', '--yes', '--json'],
        cwd
      )
      const report = reportSchema.safeParse(JSON.parse(result.stdout || 'null'))
      if (
        !report.success ||
        report.data.target !== latest ||
        (result.status && !report.data.conflicts.length)
      )
        return fail(
          'project_upgrade_failed',
          'AHK installed. Reconnect MCP and inspect ahk upgrade --dry-run before retrying.',
          data
        )
      const details = { ...data, ...report.data }
      if (report.data.conflicts.length)
        return fail(
          'conflict',
          'AHK installed. Resolve project conflicts and reconnect MCP.',
          details
        )
      return { ok: true, operation, code: 'upgraded', data: details }
    }
    return await withMaintenanceLock(cwd, async () => {
      const plan = await planEnvironment(cwd, 'upgrade', {})
      const details = { ...data, ...plan.report }
      if (plan.report.conflicts.length)
        return fail('conflict', 'Resolve local conflicts before upgrading.', details)
      const backup = commitEnvironment(cwd, plan)
      return {
        ok: true,
        operation,
        code: backup ? 'upgraded' : 'unchanged',
        data: { ...details, backup },
        notices: latest === null ? ['npm unavailable. Used installed templates only.'] : [],
      }
    })
  } catch (error) {
    try {
      data.installed = installedVersion(active)
      if (data.installed !== current || realpathSync(active) !== original)
        data.restartRequired = true
    } catch {
      data.installed = null
      data.restartRequired = true
    }
    if (data.restartRequired)
      return fail(
        'project_upgrade_failed',
        'Installation changed or is incomplete. Verify AHK, reconnect MCP and check the project before retrying.',
        data
      )
    return fail('upgrade_failed', error instanceof Error ? error.message : 'Upgrade failed.', data)
  }
}
