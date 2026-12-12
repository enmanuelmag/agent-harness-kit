import * as p from '@clack/prompts'

import { MaintenanceService } from '@/core/maintenance/operations'

import type {
  EnvironmentOperation,
  EnvironmentOptions,
  planEnvironment,
} from '@/core/environment-plan'

interface Options extends EnvironmentOptions {
  dryRun?: boolean
  diff?: boolean
  yes?: boolean
  json?: boolean
}

type Preview = Awaited<ReturnType<typeof planEnvironment>>['report'] & { planId: string }

function printPlan(operation: EnvironmentOperation, plan: Preview, diff: boolean) {
  const source = plan.source.join(', ') || 'untracked'
  console.log(
    operation === 'rollback'
      ? `Restore before ${plan.id}`
      : `${operation} ${plan.providers.join(', ')} (${source} → ${plan.target})`
  )
  for (const file of plan.files)
    console.log(`  ${file.action} ${file.path}${diff ? ' ' + file.diff : ''}`)
  for (const notice of plan.notices) console.log('  ' + notice)
  for (const path of plan.preserved) console.log(`  preserve local edits: ${path}`)
  for (const path of plan.conflicts) console.log(`  conflict: ${path}`)
  if (diff) console.log('Line ranges only. File contents are hidden to protect local settings.')
}

export async function runEnvironment(cwd: string, operation: EnvironmentOperation, opts: Options) {
  const service = new MaintenanceService(cwd)
  try {
    const result = await service.execute(operation + '.plan', { ...opts })
    if (!result.ok) throw new Error(result.message)
    const plan = result.data as Preview
    if (!opts.json) printPlan(operation, plan, !!opts.diff)
    if (
      plan.conflicts.length ||
      opts.dryRun ||
      opts.diff ||
      (!plan.files.length && operation === 'rollback')
    ) {
      if (opts.json) console.log(JSON.stringify(plan))
      if (plan.conflicts.length) process.exitCode = 1
      return
    }
    if (!opts.yes) {
      if (!process.stdin.isTTY || opts.json)
        throw new Error('Inspect with --dry-run and use --yes to apply the plan non-interactively.')
      const confirmed = await p.confirm({
        message: 'Apply these changes and save a local recovery backup?',
        initialValue: false,
      })
      if (confirmed !== true) return
    }
    const applied = await service.execute(operation + '.apply', { planId: plan.planId })
    if (!applied.ok) throw new Error(applied.message)
    if (opts.json) console.log(JSON.stringify(applied.data))
    else
      console.log(
        applied.data?.backup
          ? `Applied. Backup: .harness/backups/${applied.data.backup}. Run ahk check and reload your provider.`
          : 'Already up to date.'
      )
  } finally {
    await service.dispose()
  }
}
