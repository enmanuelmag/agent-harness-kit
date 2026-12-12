import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { createJiti } from 'jiti'

import { getDefaultHealthScriptPath } from '@/core/health-check'

import { validateArchitecture } from './architecture'
import { normalizeDatabaseDiagnostics } from './database-diagnostics'
import { loadManagedConfig, mergeManagedConfig } from './maintenance/config'
import { capabilityProviders } from './provider-capabilities'

import type { HarnessConfig, Provider } from '@/types'

/** Order is precedence: the first file that exists wins. `.json` is appended
 *  last so adding it cannot change which config an existing project resolves
 *  to — a project that already has a .ts/.mjs/.cjs config keeps loading it. */
export const BASE_NOTIFICATIONS = Symbol.for('ahk.baseNotifications')

const CONFIG_NAMES = [
  'agent-harness-kit.config.ts',
  'agent-harness-kit.config',
  'agent-harness-kit.config.mjs',
  'agent-harness-kit.config.cjs',
  'agent-harness-kit.config.json',
]

export function findConfigFile(cwd: string): string | null {
  for (const name of CONFIG_NAMES) {
    const candidate = join(cwd, name)
    if (existsSync(candidate)) return candidate
  }
  return null
}

export async function loadConfig(cwd: string): Promise<HarnessConfig> {
  const configPath = findConfigFile(cwd)
  if (!configPath) {
    throw new Error('No agent-harness-kit.config found. Run: ahk init')
  }

  let config: HarnessConfig

  if (configPath.endsWith('.json')) {
    // Read and parse directly rather than going through jiti: a JSON config is
    // pure data with no module semantics to interpret, and parsing it here lets
    // a syntax error name the file and the reason instead of surfacing as an
    // opaque module-resolution failure.
    let raw: string
    try {
      raw = readFileSync(configPath, 'utf8')
    } catch (err) {
      throw new Error(
        `Could not read ${configPath}: ${err instanceof Error ? err.message : String(err)}`
      )
    }
    try {
      config = JSON.parse(raw) as HarnessConfig
    } catch (err) {
      throw new Error(
        `${configPath} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`
      )
    }
  } else {
    // A long-running MCP server must see edits to the current policy on reload.
    const jiti = createJiti(import.meta.url, { moduleCache: false })
    // Read the top-level source directly. Native ESM/CJS loaders can otherwise
    // retain the old export after edits, even with jiti's module cache disabled.
    const mod = (await jiti.evalModule(readFileSync(configPath, 'utf8'), {
      filename: configPath, async: true, forceTranspile: true,
    })) as { default?: HarnessConfig } | HarnessConfig
    config = (mod as { default?: HarnessConfig }).default ?? (mod as HarnessConfig)
  }

  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(`agent-harness-kit.config must export a default HarnessConfig object.`)
  }

  // applyDefaults() runs the same normalizers (normalizeLegacyStorageShape,
  // normalizeLegacyAgentsKey) for every format — a JSON config carrying a
  // legacy `agents` key or a contradictory global-scope path is normalized
  // and warned about exactly like its .ts/.mjs/.cjs counterpart.
  const managed = loadManagedConfig(cwd)
  if (!managed.ok) throw new Error(`${managed.error.path}: ${managed.error.message}`)
  const loaded = applyDefaults(
    mergeManagedConfig(
      config as unknown as Record<string, unknown>,
      managed.value
    ) as unknown as HarnessConfig,
    createHash('sha256').update(realpathSync(cwd)).digest('hex')
  )
  Object.defineProperty(loaded, BASE_NOTIFICATIONS, { value: config.notifications })
  return loaded
}

type ProviderListConfig = Omit<HarnessConfig, 'provider'> & { providers: Provider[]; provider?: Provider }

/** Explicit order selects the owner of shared resources. Never infer from disk. */
export function selectedProviders(config: Pick<Partial<HarnessConfig>, 'provider' | 'providers'>): Provider[] {
  const { provider, providers } = config
  const targets = providers === undefined ? [provider ?? 'claude-code'] : providers
  if (!Array.isArray(targets) || targets.length === 0 || targets.some(p => !capabilityProviders.includes(p))) {
    throw new Error(`Choose one or more providers from ${capabilityProviders.join(', ')}.`)
  }
  if (new Set(targets).size !== targets.length) throw new Error('Remove duplicate entries from providers.')
  if (targets.includes('opencode') && targets.includes('opencode-v2')) {
    throw new Error('Choose either opencode or opencode-v2. They share the .opencode directory.')
  }
  if (provider !== undefined && provider !== targets[0]) {
    throw new Error('Set provider to the first entry in providers or remove the conflicting provider override.')
  }
  return targets
}

export function defineHarness(config: HarnessConfig | ProviderListConfig): HarnessConfig {
  const [provider] = selectedProviders(config)
  return config.provider === undefined ? { ...config, provider } : config as HarnessConfig
}

/** Detects and normalizes the legacy contradictory config shape: `scope:
 *  'global'` declared alongside now-meaningless local-only path fields.
 *
 *  This is necessary IN ADDITION to the type-level redesign (not instead of
 *  it) because `loadConfig()` loads `agent-harness-kit.config.ts` via
 *  `jiti.evalModule()` at runtime, which transpiles TS to JS and strips types
 *  entirely before the module is ever evaluated — a hard type error on
 *  `GlobalStorageConfig` protects authors who type-check their config file
 *  (IDE, `tsc --noEmit`), but gives ZERO protection against an existing
 *  config on disk that already has both fields set. Operates on the RAW
 *  untyped input (may not conform to the new types at all) and returns a
 *  normalized (stripped) plain object — never crashes, only warns. */
function normalizeLegacyStorageShape(raw: Record<string, unknown>): Record<string, unknown> {
  const storage = raw.storage as Record<string, unknown> | undefined
  const database = raw.database as Record<string, unknown> | undefined
  if (!storage || storage.scope !== 'global') return raw

  const offenders: string[] = []
  let normalizedStorage = storage
  let normalizedDatabase = database

  const omit = (obj: Record<string, unknown>, key: string): Record<string, unknown> =>
    Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key))

  if (database && typeof database.path === 'string' && database.path) {
    offenders.push('database.path')
    normalizedDatabase = omit(database, 'path')
  }
  if (typeof storage.sqlitePath === 'string' && storage.sqlitePath) {
    offenders.push('storage.sqlitePath')
    normalizedStorage = omit(normalizedStorage, 'sqlitePath')
  }

  if (offenders.length === 0) return raw

  console.warn(
    `[agent-harness-kit] storage.scope is 'global' but ${offenders.join(', ')} ${offenders.length > 1 ? 'are' : 'is'} set in ` +
      `agent-harness-kit.config.ts — ${offenders.length > 1 ? 'these are' : 'this is'} ignored under global scope and will be ` +
      `removed by a future major version. See docs/architecture.md#storage-scope.`
  )

  return { ...raw, storage: normalizedStorage, database: normalizedDatabase ?? database }
}

/** Detects and strips the removed `agents` config key entirely.
 *
 *  Supersedes the narrower normalizer that only stripped `allowedPaths` /
 *  `writablePaths` from `agents.*`: with the whole key gone, per-field
 *  stripping is subsumed — a config declaring `agents.explorer.allowedPaths`
 *  loses it because it loses `agents` altogether.
 *
 *  Same rationale as `normalizeLegacyStorageShape` above: deleting the key from
 *  `HarnessConfig` protects authors who type-check their config file, but
 *  `loadConfig()` imports the config via `jiti.evalModule()`, which strips types
 *  before evaluation — so an existing config on disk that still declares
 *  `agents` reaches us untouched. It must not crash; the key is simply dropped.
 *
 *  Operates on the RAW untyped input and returns a normalized plain object —
 *  never crashes, only warns, exactly once, no matter how many roles or fields
 *  the old config declared. */
function normalizeLegacyAgentsKey(raw: Record<string, unknown>): Record<string, unknown> {
  if (!('agents' in raw)) return raw

  const agents = raw.agents
  const roles =
    agents && typeof agents === 'object' && !Array.isArray(agents)
      ? Object.keys(agents as Record<string, unknown>)
      : []

  const normalized = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== 'agents'))

  console.warn(
    `[agent-harness-kit] The 'agents' key is set in agent-harness-kit.config.ts` +
      `${roles.length > 0 ? ` (${roles.map((r) => `agents.${r}`).join(', ')})` : ''} ` +
      `but no longer has any effect — it has been removed and is ignored. ` +
      `Per-agent settings now live in the generated agent file itself, which is yours to edit: ` +
      `write role instructions in the body of ` +
      `.claude/agents/<role>.md (Claude Code), .opencode/agents/<role>.md (OpenCode) or ` +
      `.codex/agents/<role>.toml (Codex CLI). 'ahk build' creates those files when missing and never ` +
      `overwrites them; use 'ahk build --force' to regenerate them from the packaged templates. ` +
      `Remove the 'agents' key from your config. See docs/architecture.md#agent-restrictions.`
  )

  return normalized
}

function applyDefaults(config: HarnessConfig, missingProjectId?: string): HarnessConfig {
  const normalized = normalizeLegacyAgentsKey(
    normalizeLegacyStorageShape(config as unknown as Record<string, unknown>)
  )
  const c = normalized as Partial<HarnessConfig>
  validateArchitecture(c.architecture)

  const scope: 'local' | 'global' = c.storage?.scope === 'global' ? 'global' : 'local'
  const projectId = c.storage?.projectId ?? missingProjectId ?? randomUUID()
  const baseStorage = {
    dir: '.harness',
    tasks: { adapter: 'mcp' as const },
    sections: {
      toolsUsed: true,
      filesModified: true,
      result: true,
      blockers: true,
      nextSteps: false,
    },
  }

  const storageOverrides = (c.storage ?? {}) as Record<string, unknown>

  const storage: HarnessConfig['storage'] =
    scope === 'global'
      ? ({
          ...baseStorage,
          ...storageOverrides,
          tasks: { adapter: 'mcp' },
          scope: 'global',
          projectId,
        } as HarnessConfig['storage'])
      : ({
          ...baseStorage,
          ...storageOverrides,
          tasks: { adapter: 'mcp' },
          scope: 'local',
          projectId,
        } as HarnessConfig['storage'])

  return {
    ...(normalized as unknown as HarnessConfig),
    provider: selectedProviders(c)[0],
    project: {
      docsPath: './docs',
      agentsMd: './AGENTS.md',
      ...c.project,
    } as HarnessConfig['project'],
    databaseDiagnostics: normalizeDatabaseDiagnostics(c.databaseDiagnostics),
    database: c.database ?? { type: 'sqlite' as const },
    storage,
    health: {
      scriptPath: getDefaultHealthScriptPath(),
      required: true,
      ...c.health,
    },
    tools: {
      mcp: { enabled: true, port: 3742 },
      scripts: { enabled: true, outputDir: './.harness/scripts' },
      ...c.tools,
    } as HarnessConfig['tools'],
  }
}
