import * as p from '@clack/prompts'
import pc from 'picocolors'

import { loadConfig } from '@/core/config'
import { projectMcpPaths } from '@/core/detect-environment'
import { getProviderSkillsDir } from '@/core/doctor'
import { generationPlan } from '@/core/generation-state'
import { MaintenanceService } from '@/core/maintenance/operations'
import { preflightOpenCodeV2 } from '@/core/materializer/opencode-v2'
import { inspectOpenCodeNotificationPlugin } from '@/core/notifications/install'
import { parseCapabilityProvider, providerCapabilities } from '@/core/provider-capabilities'

import { formatCapabilities } from './capabilities'

import type { HarnessConfig, Provider } from '@/types'

interface MigrateOptions {
  to?: string
  dryRun?: boolean
  json?: boolean
}

export async function runMigrate(cwd: string, opts: MigrateOptions): Promise<void> {
  if (opts.json && !opts.dryRun)
    throw new Error('Use --json with --dry-run for a provider migration preview.')
  if (opts.dryRun && !opts.to)
    throw new Error('Choose a target with --to <provider> for a migration preview.')
  const config = await loadConfig(cwd)

  let target: Provider
  if (opts.to !== undefined) {
    target = parseCapabilityProvider(opts.to)
  } else {
    const val = await p.select({
      message: 'Migrate to provider',
      options: [
        { value: 'claude-code', label: 'Claude Code' },
        { value: 'opencode', label: 'OpenCode' },
        { value: 'opencode-v2', label: 'OpenCode V2' },
        { value: 'codex-cli', label: 'Codex CLI' },
        { value: 'grok-cli', label: 'Grok CLI' },
        { value: 'cursor', label: 'Cursor' },
      ],
    })
    if (p.isCancel(val)) {
      p.cancel('Cancelled.')
      process.exit(0)
    }
    target = val as Provider
  }

  if (target === config.provider && !opts.dryRun) {
    console.log(pc.dim(`Already on ${target} — nothing to migrate.`))
    return
  }

  const service = new MaintenanceService(cwd)
  try {
    const plan = await service.execute('migrate.provider.plan', { to: target, force: true })
    if (!plan.ok) throw new Error(`${plan.code}: ${plan.message ?? ''}`)
    if (opts.dryRun) {
      const preview = await previewMigration(cwd, config, target)
      console.log(
        opts.json
          ? JSON.stringify(preview)
          : [
              `Preview only: ${preview.from} → ${target}`,
              ...preview.blockers.map((message) => `Blocked: ${message}`),
              ...preview.warnings,
              ...preview.files.map((item) => `  ${item.path} (${item.status})`),
              ...preview.locations.map((path) => `  Inspect ${path}`),
              ...preview.changes.map(
                (change) => `${change.key}: ${change.before.detail} → ${change.after.detail}`
              ),
              'Target AHK defaults (verify actual access in the host)',
              formatCapabilities(preview.target),
            ].join('\n')
      )
      if (preview.blockers.length) process.exitCode = 1
      return
    }
    const result = await service.execute('migrate.provider.apply', { planId: plan.data!.planId })
    if (!result.ok) throw new Error(`${result.code}: ${result.message ?? ''}`)
    p.log.success(`Migrated to ${target}; stored configuration and generated files updated.`)
  } finally {
    await service.dispose()
  }
}

async function previewMigration(cwd: string, config: HarnessConfig, to: Provider) {
  const from = config.provider
  const source = providerCapabilities(from).capabilities
  const target = providerCapabilities(to)
  const keys = Object.keys(source) as Array<keyof typeof source>
  const changes = keys
    .map((key) => ({ key, before: source[key], after: target.capabilities[key] }))
    .filter(({ before, after }) => before.level !== after.level || before.detail !== after.detail)
  const blockers: string[] = []
  const warnings: string[] = []
  if (config.providers?.length && from !== to)
    blockers.push(
      'Edit providers in project configuration and run ahk sync to change the selected list.'
    )
  if (from === to) warnings.push('Already selected. Nothing to migrate.')
  else if (from === 'opencode-v2' && to === 'opencode') {
    blockers.push(
      'Restore the verified pre-migration backup before selecting OpenCode V1. V2 settings cannot be converted automatically.'
    )
  } else if (to === 'opencode-v2') {
    for (const version of ['opencode', 'opencode-v2'] as const) {
      const plugin = await inspectOpenCodeNotificationPlugin(cwd, version)
      if ((plugin.present && !plugin.owned) || (plugin.manifestPresent && !plugin.manifestValid)) {
        blockers.push(
          `Resolve the custom ${version} notification plugin or its ownership manifest before migrating.`
        )
      }
    }
    try {
      preflightOpenCodeV2({ ...config, provider: to }, cwd, from === 'opencode')
    } catch (error) {
      blockers.push(error instanceof Error ? error.message : String(error))
    }
  } else {
    warnings.push(
      'Save local edits. Existing native settings and local instructions require review.'
    )
  }
  const files =
    from === to
      ? []
      : generationPlan(cwd, { ...config, provider: to })
          .inspect()
          .map(({ path, status }) => ({ path, status }))
  const locations = from === to ? [] : [...projectMcpPaths(to), getProviderSkillsDir(to)]
  if (files.some((file) => ['unverified', 'customized'].includes(file.status))) {
    warnings.push(
      'Compare customized or unverified files with the target templates before applying. Back up personal instructions.'
    )
  }
  if (
    to !== 'opencode-v2' &&
    files.some(
      (file) => file.path !== 'AGENTS.md' && ['unverified', 'customized'].includes(file.status)
    )
  ) {
    blockers.push('Resolve customized destination agents before migration.')
  }
  return { dryRun: true, from, target, files, locations, changes, warnings, blockers }
}
