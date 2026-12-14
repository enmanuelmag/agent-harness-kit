import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { applyConfigDefaults } from '@/commands/init-helpers'

import { findConfigFile, loadConfig, selectedProviders } from './config'
import { detectEnvironment } from './detect-environment'
import { getProviderSkillsDir } from './doctor'
import { generationPlan } from './generation-state'
import { applyChanges, type Change, digest, rollbackPlan } from './generation-transaction'
import { legacyAgentFiles, retiredEngineerPath } from './materializer/native-agent-path'
import { matchesPreviousOpenCodeAgent } from './materializer/opencode'
import { retiredEngineer } from './materializer/retired-engineer'
import { appendGitignore, ensureNativeHealthScaffold } from './materializer/scaffold-utils'
import { configJson } from './materializer/templates'
import { prepareShadow, preserveNativeSettings, renderProviders, skillBase } from './multi-provider'
import { pkg } from './package-data'
import { parseCapabilityProvider } from './provider-capabilities'

import type { Provider } from '@/types'

export interface EnvironmentOptions {
  provider?: string
  name?: string
  docs?: string
  storageScope?: string
  generation?: string
  projectId?: string
}
export type EnvironmentOperation = 'upgrade' | 'adopt' | 'rollback'

function adoption(cwd: string, opts: EnvironmentOptions) {
  if (findConfigFile(cwd))
    throw new Error('Already configured. Run ahk upgrade --dry-run or ahk sync.')
  if (
    [
      '.harness/harness.db',
      '.harness/storage-state.json',
      'agent-harness-kit.config.local.json',
    ].some((path) => existsSync(join(cwd, path)))
  ) {
    throw new Error(
      'Existing AHK storage or local settings found. Restore the original project configuration before adoption.'
    )
  }
  const inventory = detectEnvironment(cwd)
  const detected = inventory.providers
  if (!opts.provider && (!detected.length || detected.includes('opencode-unknown'))) {
    throw new Error(
      'Choose --provider <name> or a comma-separated list. Inspect ambiguous paths with ahk detect.'
    )
  }
  const providers = (opts.provider?.split(',') ?? detected).map((p) =>
    parseCapabilityProvider(p.trim())
  )
  const provider = providers[0]
  const scope = opts.storageScope ?? 'local'
  if (scope !== 'local' && scope !== 'global') throw new Error('Choose local or global storage.')
  const name = opts.name || basename(cwd)
  const description = 'Existing project ' + name
  const docsPath = opts.docs || './docs'
  const config = applyConfigDefaults({
    name,
    description,
    docsPath,
    scope,
    provider,
    projectId: opts.projectId,
  })
  if (providers.length > 1) config.providers = providers
  selectedProviders(config)
  const json = JSON.parse(
    configJson({
      name,
      description,
      provider,
      docsPath,
      scope,
      projectId: config.storage.projectId,
      port: config.tools.mcp.port,
      tasksAdapter: 'mcp',
    })
  )
  return {
    config,
    content: JSON.stringify({ ...json, providers: config.providers }, null, 2) + '\n',
  }
}

// Git's three-way merge operates only on isolated inputs. Missing Git or
// overlapping edits require manual review; never install conflict markers.
function merge(local: Buffer, base: Buffer, next: Buffer) {
  if (local.subarray(0, base.length).equals(base))
    return Buffer.concat([next, local.subarray(base.length)])
  const dir = mkdtempSync(join(tmpdir(), 'ahk-merge-'))
  try {
    const files = [local, base, next].map((bytes, i) => {
      const file = join(dir, String(i))
      writeFileSync(file, bytes, { mode: 0o600 })
      return file
    })
    const result = spawnSync('git', ['merge-file', '-p', ...files], { cwd: dir, timeout: 5000 })
    return result.status === 0 ? result.stdout : undefined
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// Show exact change ranges without printing credentials or private instructions.
function changedLines(change: Change) {
  const lines = (data: Buffer | null) => (data ? data.toString().split('\n') : [])
  const a = lines(change.before),
    b = lines(change.after)
  let start = 0,
    end = 0
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++
  while (
    end < Math.min(a.length, b.length) - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++
  return `@@ -${start + 1},${a.length - start - end} +${start + 1},${b.length - start - end} @@`
}

function preview(
  changes: Change[],
  conflicts: string[],
  preserved: string[],
  source: string[],
  providers: Provider[],
  id?: string
) {
  const files = changes
    .filter((c) => !c.path.startsWith('.harness/generation-bases/'))
    .map((c) => ({
      path: c.path,
      action: c.before === null ? 'create' : c.after === null ? 'remove' : 'update',
      beforeBytes: c.before?.length ?? 0,
      afterBytes: c.after?.length ?? 0,
      diff: changedLines(c),
    }))
  const notices: string[] = []
  for (const provider of providers) {
    const path = retiredEngineerPath(provider)
    if (path && preserved.includes(path))
      notices.push(`${path} differs from AHK's former Engineer. Move custom instructions to AGENTS.md before retiring it manually if it duplicates the main session.`)
  }
  if (preserved.includes('AGENTS.md'))
    notices.push('Review custom AGENTS.md. The main session should act as Engineer and delegate only to specialists.')
  if (files.some((f) => f.path === 'agent-harness-kit.config.json' && f.action === 'remove')) {
    notices.push(
      'Undoing adoption preserves task storage. Save the configuration and project ID before restoring. To reconnect an existing database, restore that configuration instead of adopting again.'
    )
  }
  if (files.some((f) => f.action !== 'remove' && f.path.startsWith('.codex/agents/')))
    notices.push(
      'Review generated Codex agent permissions before starting a session. The role templates request full access.'
    )
  return {
    changes,
    report: { notices, providers, source, target: pkg.version, files, conflicts, preserved, id },
    fingerprint: createHash('sha256')
      .update(
        JSON.stringify([
          source,
          providers,
          id,
          conflicts,
          preserved,
          changes.map((c) => [c.path, digest(c.before), digest(c.after), c.mode]),
        ])
      )
      .digest('hex'),
  }
}

export async function planEnvironment(
  cwd: string,
  operation: EnvironmentOperation,
  opts: EnvironmentOptions
) {
  if (operation === 'rollback') {
    const { id, conflicts, changes } = rollbackPlan(cwd, opts.generation)
    return preview(changes, conflicts, [], [], [], id)
  }
  if (operation === 'adopt' && findConfigFile(cwd)) {
    return preview([], [], ['Project is configured. Use ahk upgrade or ahk sync.'], [], [])
  }
  const adopted = operation === 'adopt' ? adoption(cwd, opts) : undefined
  const config = adopted?.config ?? (await loadConfig(cwd))
  const providers = selectedProviders(config)
  const shadow = prepareShadow(config, cwd)
  const { root, before } = shadow
  const conflicts: string[] = [],
    preserved: string[] = []
  const source = new Set<string>()
  try {
    const inventory = detectEnvironment(root)
    const legacy = providers.flatMap(legacyAgentFiles).filter((path) => before.has(path))
    if (legacy.length)
      return preview(
        [],
        legacy.map(
          (path) => path + ' — move legacy instructions to Engineer and archive this file first.'
        ),
        [],
        ['legacy'],
        providers
      )
    if (adopted) {
      writeFileSync(join(root, 'agent-harness-kit.config.json'), adopted.content, { flag: 'wx' })
      ensureNativeHealthScaffold(root)
    }
    appendGitignore(root)
    const plans = providers.map((provider) => generationPlan(root, { ...config, provider }))
    for (const plan of plans)
      for (const item of Object.values(plan.files)) source.add(item.generatorVersion)
    await renderProviders(config, root, false)
    for (const plan of plans) {
      const merged = new Set<string>()
      for (const { relPath: path, content } of plan.entries) {
        const local = before.get(path)
        const next = Buffer.from(content)
        if (!local || local.equals(next) || readFileSync(join(root, path)).equals(next)) continue
        if (path.startsWith('.opencode/agents/') && providers.includes('opencode') &&
            matchesPreviousOpenCodeAgent(local.toString(), content)) {
          writeFileSync(join(root, path), next)
          continue
        }
        const base = plan.base(path)
        if (!base || base.equals(next)) {
          if (plan.files[path] && plan.files[path].generatedHash !== digest(next) && !base) {
            if (plan.files[path].generatedHash === digest(local))
              writeFileSync(join(root, path), next)
            else
              conflicts.push(path + ' — previous template unavailable. Compare with your backup.')
          } else preserved.push(path)
          continue
        }
        const updated = local.equals(base) ? next : merge(local, base, next)
        if (!updated)
          conflicts.push(path + ' — compare overlapping edits with the last generated template.')
        else {
          writeFileSync(join(root, path), updated)
          if (!updated.equals(next)) merged.add(path)
        }
      }
      plan.record(merged)
    }
    // Stage removals alongside the guide update so preview, stale-plan checks,
    // backup and rollback cover both. Never trust a path or state hash alone.
    if (operation === 'upgrade') {
      for (const provider of providers) {
        const retired = retiredEngineer(provider, config.project.name)
        if (!retired) continue
        const local = before.get(retired.path)
        if (!local) continue
        if (retired.matches(local)) rmSync(join(root, retired.path))
        else preserved.push(retired.path)
      }
    }
    preserveNativeSettings(root, before, providers, inventory, conflicts, preserved)
    const skillRoots = providers.map((p) => getProviderSkillsDir(p) + '/')
    for (const change of shadow.changes()) {
      const { path, before: local, after } = change
      if (!local || !skillRoots.some((prefix) => path.startsWith(prefix))) continue
      const base = skillBase(before, path)
      if (base?.equals(local)) continue
      if (!base || !after) {
        conflicts.push(path + ' — back up customized skill content before replacing it.')
        continue
      }
      const updated = base.equals(after) ? local : merge(local, base, after)
      if (!updated) conflicts.push(path + ' — resolve conflicting skill edits.')
      else {
        writeFileSync(join(root, path), updated)
        preserved.push(path)
      }
    }
    const plan = preview(shadow.changes(), conflicts, preserved, [...source], providers)
    plan.fingerprint = createHash('sha256')
      .update(plan.fingerprint)
      .update(JSON.stringify([...before].map(([path, data]) => [path, digest(data)])))
      .update(JSON.stringify(config))
      .digest('hex')
    return plan
  } finally {
    shadow.cleanup()
  }
}

export function commitEnvironment(cwd: string, plan: Awaited<ReturnType<typeof planEnvironment>>) {
  if (plan.report.conflicts.length)
    throw new Error('Resolve the reported conflicts and preview again.')
  return applyChanges(cwd, plan.changes)
}
