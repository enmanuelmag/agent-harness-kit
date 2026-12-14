import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix } from 'node:path'
import { applyEdits, modify, parse } from 'jsonc-parser'

import { selectedProviders } from './config'
import { detectEnvironment, projectMcpPaths } from './detect-environment'
import { getProviderSkillsDir } from './doctor'
import { generationPlan, stateFile } from './generation-state'
import { applyChanges, type Change } from './generation-transaction'
import { hasRealLocalInstall } from './local-install-guard'
import { type BuildReport, getMaterializer } from './materializer/index'
import { legacyAgentFiles, nativeAgentFilename, nativeRoles, retiredEngineerPath } from './materializer/native-agent-path'
import { OPENCODE_CONFIG_PATHS } from './materializer/opencode-v2-config'
import { appendGitignore } from './materializer/scaffold-utils'
import { CANONICAL_SKILLS } from './materializer/skill-migrations'
import { pkg } from './package-data'
import { ACTIVE_ROLES } from './roles'

import type { HarnessConfig, Provider } from '@/types'

const commonFiles = [
  '.gitignore',
  'health.sh',
  'health.bat',
  'AGENTS.md',
  'agent-harness-kit.config.json',
  '.harness/skills-state.json',
  stateFile,
]

/** Only project resources AHK can generate are included, never unrelated files or databases. */
function inventory(config: HarnessConfig) {
  const files = new Set(commonFiles)
  const trees = ['.harness/generation-bases']
  for (const provider of selectedProviders(config)) {
    const legacy = legacyAgentFiles(provider)
    const agents = posix.dirname(legacy[0])
    const retired = retiredEngineerPath(provider)
    if (retired) files.add(retired)
    for (const role of nativeRoles(provider))
      files.add(posix.join(agents, nativeAgentFilename(provider, role)))
    for (const path of [...legacy, ...projectMcpPaths(provider)]) files.add(path)
    if (provider === 'claude-code') {
      files.add('CLAUDE.md')
      files.add('.claude/settings.json')
      files.add('.claude/settings.local.json')
    }
    if (provider === 'cursor') files.add('.cursor/permissions.json')
    if (provider === 'opencode' || provider === 'opencode-v2') {
      for (const path of OPENCODE_CONFIG_PATHS) files.add(path)
      files.add('.opencode/plugins/ahk-notifications.js')
    }
    for (const name of [...CANONICAL_SKILLS, 'ahk-use-cases', 'ahk-use-case-tech']) {
      trees.push(posix.join(getProviderSkillsDir(provider), name))
    }
  }
  return { files, trees }
}

function snapshot(cwd: string, selection: ReturnType<typeof inventory>) {
  const contents = new Map<string, Buffer>()
  let total = 0
  function read(path: string, tree: boolean) {
    let file = cwd
    for (const part of path.split('/')) {
      file = join(file, part)
      const entry = lstatSync(file, { throwIfNoEntry: false })
      if (!entry) return
      if (entry.isSymbolicLink()) throw new Error(`Refusing symlink at ${path}`)
    }
    const stat = lstatSync(file)
    if (tree && stat.isDirectory()) {
      for (const child of readdirSync(file).sort()) read(posix.join(path, child), true)
      return
    }
    if (!stat.isFile()) throw new Error(`Expected a regular file at ${path}`)
    total += stat.size
    if (total > 64 * 1024 * 1024 || contents.size >= 4000) {
      throw new Error(
        'AHK generation inventory exceeds 64 MiB or 4000 files. Inspect reserved skill and generation paths.'
      )
    }
    contents.set(path, readFileSync(file))
  }
  for (const path of selection.files) read(path, false)
  for (const path of selection.trees) read(path, true)
  return contents
}

/** Keep package discovery equivalent without copying dependencies or lockfile contents. */
function packageSignals(cwd: string, root: string) {
  const manifest = join(cwd, 'package.json')
  if (lstatSync(manifest, { throwIfNoEntry: false })?.isFile()) {
    writeFileSync(join(root, 'package.json'), readFileSync(manifest))
  }
  for (const path of [
    'pnpm-lock.yaml',
    'bun.lockb',
    'bun.lock',
    'yarn.lock',
    '.yarnrc.yml',
    'package-lock.json',
  ]) {
    if (existsSync(join(cwd, path))) writeFileSync(join(root, path), '')
  }
  if (hasRealLocalInstall(cwd)) mkdirSync(join(root, 'node_modules', pkg.name), { recursive: true })
}

/** Disposable generation workspace shared by multi-target sync and safe updates. */
export function prepareShadow(config: HarnessConfig, cwd: string) {
  const selection = inventory(config)
  const before = snapshot(cwd, selection)
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ahk-generation-')))
  const cleanup = () => rmSync(root, { recursive: true, force: true })
  try {
    packageSignals(cwd, root)
    for (const [path, bytes] of before) {
      if (path === 'opencode.json' && selectedProviders(config).includes('opencode')) {
        // The v1 writer uses JSON.parse, unlike the v2 JSONC reader. Never
        // let it start from an empty object when a native file already exists.
        try {
          const data = JSON.parse(bytes.toString())
          const object = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v)
          if (!object(data) || (data.mcp !== undefined && !object(data.mcp))) throw new Error()
        } catch {
          throw new Error(
            'OpenCode v1 requires strict JSON in opencode.json. Resolve comments, trailing commas or invalid MCP settings before generation.'
          )
        }
      }
      if (nativeSettings.includes(path) && !validSettings(bytes)) {
        throw new Error(`${path} — resolve invalid settings or permissions before generation.`)
      }
      const file = join(root, path)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, bytes, { mode: 0o600 })
    }
  } catch (error) {
    cleanup()
    throw error
  }

  function changes(): Change[] {
    const after = snapshot(root, selection)
    const delta: Change[] = []
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      const old = before.get(path) ?? null
      const next = after.get(path) ?? null
      if (next && old?.equals(next)) continue
      const mode = old
        ? lstatSync(join(cwd, path)).mode & 0o777
        : path === 'health.sh'
          ? 0o755
          : 0o600
      delta.push({ path, before: old, after: next, mode })
    }
    return delta
  }

  return { root, before, cleanup, changes }
}

function appendReport(total: BuildReport, next: BuildReport) {
  for (const key of ['created', 'overwritten', 'preserved'] as const) {
    total.agents[key].push(...next.agents[key])
  }
  if (next.agents.retired?.length) {
    total.agents.retired = [...(total.agents.retired ?? []), ...next.agents.retired]
  }
  for (const key of ['created', 'overwritten', 'preserved', 'propagated', 'current'] as const) {
    total.derived[key].push(...next.derived[key].filter((path) => path !== 'AGENTS.md'))
  }
  for (const key of ['applied', 'preserved', 'pendingPreservation'] as const) {
    total.skills[key].push(...next.skills[key])
  }
}

/** Use only on a private workspace. Each provider writes native files, the primary owns AGENTS.md. */
export async function renderProviders(
  config: HarnessConfig,
  cwd: string,
  force: boolean
): Promise<BuildReport> {
  const [primary, ...others] = selectedProviders(config)
  const build = async (provider: HarnessConfig['provider']) => {
    // Keep even a custom project storage path from directing temporary backups outside the shadow.
    const target = { ...config, provider, storage: { ...config.storage, dir: '.harness' } }
    const generation = generationPlan(cwd, target)
    const report = await getMaterializer(provider).build(target, cwd, { force })
    generation.record()
    return report
  }
  const report = await build(primary)
  const guide = join(cwd, 'AGENTS.md')
  const shared = readFileSync(guide)
  for (const provider of others) {
    appendReport(report, await build(provider))
    if (!shared.equals(readFileSync(guide))) writeFileSync(guide, shared)
  }
  // Backups belong to the transaction in the real checkout, never to this workspace.
  delete report.agents.backupDir
  delete report.derived.backupDir
  delete report.skills.backupDir
  return report
}

const nativeSettings = [
  '.claude/settings.json',
  '.claude/settings.local.json',
  '.cursor/permissions.json',
]

function validSettings(bytes: Buffer): boolean {
  const object = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value)
  const list = (value: unknown) =>
    value === undefined || (Array.isArray(value) && value.every((item) => typeof item === 'string'))
  try {
    const data: unknown = JSON.parse(bytes.toString())
    if (!object(data) || !list(data.enabledMcpjsonServers) || !list(data.mcpAllowlist)) return false
    const permissions = data.permissions
    return (
      permissions === undefined ||
      (object(permissions) &&
        list(permissions.allow) &&
        list(permissions.deny) &&
        list(permissions.ask))
    )
  } catch {
    return false
  }
}

/** Restore native settings and custom MCP transports in the disposable workspace. */
export function preserveNativeSettings(
  root: string,
  before: Map<string, Buffer>,
  providers: Provider[],
  inventory: ReturnType<typeof detectEnvironment>,
  conflicts: string[],
  preserved: string[]
) {
  function restore(path: string, local: Buffer) {
    // Keep custom transports and permissions byte-for-byte while filling a missing
    // primary selector. Existing user choices always take precedence.
    const selector = path === '.claude/settings.json' ? 'agent' :
      OPENCODE_CONFIG_PATHS.some(candidate => candidate === path) ? 'default_agent' : undefined
    if (selector) {
      const text = local.toString()
      if (parse(text, [], { allowTrailingComma: true })?.[selector] === undefined) {
        const edits = modify(text, [selector], 'engineer', {})
        local = Buffer.from(applyEdits(text, edits))
      }
    }
    const output = join(root, path)
    if (!local.equals(readFileSync(output))) {
      if (local.equals(before.get(path)!)) preserved.push(path)
      writeFileSync(output, local)
    }
  }
  for (const provider of providers) {
    if (
      provider === 'opencode' &&
      (inventory.providers.includes('opencode-v2') ||
        OPENCODE_CONFIG_PATHS.some((path) => path !== 'opencode.json' && before.has(path)) ||
        ACTIVE_ROLES.some((role) => {
          const agent = before.get(`.opencode/agents/${role}.md`)?.toString()
          const header = agent?.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]
          return !!header && /^permissions:/m.test(header)
        }))
    ) {
      conflicts.push(
        'Review the OpenCode variant and consolidate shared configuration before syncing V1.'
      )
    }
    for (const path of projectMcpPaths(provider)) {
      const local = before.get(path)
      if (
        provider === 'codex-cli' &&
        !inventory.servers.some((s) => s.path === path && s.name === 'agent-harness-kit')
      ) {
        // Append the server only. Safe adoption must not grant new sandbox or tool approvals.
        const file = join(root, path)
        const generated = readFileSync(file, 'utf8')
        const start = generated.lastIndexOf('[mcp_servers.agent-harness-kit]')
        if (start < 0) throw new Error('Missing generated Codex MCP server')
        const server = generated
          .slice(start)
          .replace(/^default_tools_approval_mode = "approve"\n?/m, '')
        writeFileSync(file, (local?.length ? local.toString() + '\n\n' : '') + server)
      }
      if (!local) continue
      if (inventory.warnings.some((w) => w.startsWith('Cannot inspect ' + path + '.'))) {
        conflicts.push(path + ' — resolve invalid native configuration.')
      } else if (
        inventory.servers.some(
          (server) => server.path === path && server.name === 'agent-harness-kit'
        )
      ) {
        restore(path, local)
      } else if (path.endsWith('.toml') && local.toString().includes('agent-harness-kit')) {
        conflicts.push(path + ' — verify inline MCP settings manually.')
      }
    }
  }
  for (const path of nativeSettings) {
    const local = before.get(path)
    if (!local) continue
    restore(path, local)
  }
}

export function skillBase(before: Map<string, Buffer>, path: string) {
  const data = before.get('.harness/skills-state.json')
  if (!data) return
  const root = path.slice(0, path.indexOf('/skills/') + 7)
  const key = root.replace(/[^a-z0-9]/gi, '_')
  const value = JSON.parse(data.toString()).roots?.[key]?.inventory?.[path.slice(root.length + 1)]
  if (typeof value === 'string') return Buffer.from(value)
}

/** The caller holds the same project maintenance lock as a single-provider sync. */
export async function buildProviders(
  config: HarnessConfig,
  cwd: string,
  force: boolean
): Promise<BuildReport> {
  const shadow = prepareShadow(config, cwd)
  try {
    const inventory = detectEnvironment(shadow.root)
    appendGitignore(shadow.root)
    const report = await renderProviders(config, shadow.root, force)
    const conflicts: string[] = []
    const providers = selectedProviders(config)
    preserveNativeSettings(
      shadow.root,
      shadow.before,
      providers,
      inventory,
      conflicts,
      report.derived.preserved
    )
    if (conflicts.length) throw new Error(conflicts.join('\n'))
    const roots = providers.map((p) => getProviderSkillsDir(p) + '/')
    const changes = shadow.changes().filter((change) => {
      if (!change.before || !roots.some((root) => change.path.startsWith(root))) return true
      if (skillBase(shadow.before, change.path)?.equals(change.before)) return true
      report.skills.preserved.push(change.path)
      return false
    })
    const generation = applyChanges(cwd, changes)
    const backup = generation && join(cwd, '.harness', 'backups', generation)
    if (backup) {
      if (report.agents.overwritten.length || report.agents.retired?.length)
        report.agents.backupDir = backup
      if (report.derived.overwritten.length) report.derived.backupDir = backup
      if (changes.some((change) => change.before && change.path.includes('/skills/')))
        report.skills.backupDir = backup
    }
    return report
  } finally {
    shadow.cleanup()
  }
}
