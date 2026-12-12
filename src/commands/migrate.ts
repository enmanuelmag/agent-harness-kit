import * as p from '@clack/prompts'
import pc from 'picocolors'

import { loadConfig } from '@/core/config'
import { MaintenanceService } from '@/core/maintenance/operations'

import type { Provider } from '@/types'

interface MigrateOptions {
  to?: string
}

export async function runMigrate(cwd: string, opts: MigrateOptions): Promise<void> {
  const config = await loadConfig(cwd)

  let target: Provider
  if (opts.to && ['claude-code', 'opencode', 'opencode-v2', 'codex-cli', 'grok-cli', 'cursor'].includes(opts.to)) {
    target = opts.to as Provider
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

  if (target === config.provider) {
    console.log(pc.dim(`Already on ${target} — nothing to migrate.`))
    return
  }

  const service = new MaintenanceService(cwd)
  try {
    const plan = await service.execute('migrate.provider.plan', { to: target, force: true })
    if (!plan.ok) throw new Error(`${plan.code}: ${plan.message ?? ''}`)
    const result = await service.execute('migrate.provider.apply', { planId: plan.data!.planId })
    if (!result.ok) throw new Error(`${result.code}: ${result.message ?? ''}`)
    p.log.success(`Migrated to ${target}; stored configuration and generated files updated.`)
  } finally { await service.dispose() }

}
