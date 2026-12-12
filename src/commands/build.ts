import * as p from '@clack/prompts'
import pc from 'picocolors'

import { terminateCliFailure } from '@/core/cli-boundary'
import { loadConfig } from '@/core/config'
import { MaintenanceService } from '@/core/maintenance/operations'
import { getMaterializer } from '@/core/materializer/index'
import { collectOperationalNotices } from '@/core/operational-notices'

import type { BuildReport } from '@/core/materializer/index'

export interface BuildOptions {
  watch?: boolean
  sync?: boolean
  force?: boolean
}

export async function runBuild(cwd: string, opts: BuildOptions): Promise<void> {
  await buildOnce(cwd, opts.force)

  if (opts.sync) {
    p.log.step('Syncing agent permissions...')
    const config = await loadConfig(cwd)
    const materializer = getMaterializer(config.provider)
    await materializer.syncPermissions(cwd)
  }

  if (opts.watch) {
    const service = new MaintenanceService(cwd)
    try {
      const result = await service.execute('watch.start')
      if (!result.ok) throw new Error(`${result.code}: ${result.message ?? ''}`)
      p.log.info('Watching agent-harness-kit.config for changes...')
      await new Promise<void>((resolveStop) => {
        const onStop = () => { clearInterval(timer); resolveStop() }
        const timer = setInterval(() => {
          void service.execute('watch.status').then(async status => {
            const jobs = status.data?.jobs as { state: string; error?: string }[]
            const failed = jobs?.find(job => job.state === 'failed')
            if (failed) { clearInterval(timer); process.off('SIGINT', onStop); await service.dispose(); terminateCliFailure({ context: 'ahk build --watch rebuild', message: failed.error ?? 'Watcher failed', cause: failed.error }) }
          })
        }, 250)
        process.once('SIGINT', onStop)
      })
    } finally { await service.dispose() }
  }

}

export async function buildOnce(cwd: string, force?: boolean): Promise<void> {
  const config = await loadConfig(cwd)

  const spinner = p.spinner()
  spinner.start('Rebuilding files...')

  try {
    const service = new MaintenanceService(cwd)
    const outcome = await service.execute('build', { force })
    await service.dispose()
    if (!outcome.ok) throw new Error(`${outcome.code}: ${outcome.message ?? ''}`)
    const report = outcome.data!.report as BuildReport
    spinner.stop(pc.green('Build complete'))

    // ── Config-derived files (AGENTS.md, and CLAUDE.md for claude-code) ──
    // Report the ACTUAL per-file outcome rather than a static line. Files that
    // are up to date (created / already current / config propagated) are
    // announced quietly; hand-edited files are called out LOUDLY so a user who
    // expects config to propagate is not left thinking it silently did.
    const d = report.derived
    const upToDate = [...d.created, ...d.current, ...d.propagated]
    if (upToDate.length > 0) {
      p.log.success(upToDate.join(', '))
    }
    if (d.propagated.length > 0) {
      p.log.info(
        `Propagated config changes to ${d.propagated.length} generated file(s):\n  ${d.propagated.join('\n  ')}`
      )
    }
    if (d.overwritten.length > 0) {
      p.log.warn(
        pc.yellow(
          `--force REGENERATED ${d.overwritten.length} hand-edited generated file(s), discarding your edits:\n  ` +
            d.overwritten.join('\n  ')
        )
      )
      if (d.backupDir) {
        p.log.info(pc.yellow(`  Previous content backed up → ${d.backupDir}`))
      }
    }
    if (d.preserved.length > 0) {
      // The anti-"silently stale" guard: these files diverge from the current
      // config but were hand-edited, so build left them alone. Say so loudly.
      p.log.warn(
        pc.yellow(
          `Left ${d.preserved.length} hand-edited generated file(s) UNTOUCHED — your edits are safe:\n  ` +
            d.preserved.join('\n  ') +
            `\n  These no longer match the current config. Re-run with --force to regenerate them\n  ` +
            `(this DESTROYS your edits; a backup is written first).`
        )
      )
    }

    p.log.success(`Agent definitions (${config.provider})`)
    p.log.success('MCP config')

    const { created, overwritten, preserved, backupDir, retired } = report.agents

    if (created.length > 0) {
      p.log.info(`Created ${created.length} missing agent file(s):\n  ${created.join('\n  ')}`)
    }

    if (overwritten.length > 0) {
      // Name every file that lost its customizations. A count alone would not
      // let the user tell which of their edits are now only in the backup.
      p.log.warn(
        pc.yellow(
          `--force REGENERATED ${overwritten.length} existing agent file(s), discarding any customizations:\n  ` +
            overwritten.join('\n  ')
        )
      )
      if (backupDir) {
        p.log.info(pc.yellow(`  Previous content backed up → ${backupDir}`))
      }
    }

    if (retired?.length) {
      p.log.info(`Retired legacy agent file(s): ${retired.join(', ')}. Previous content backed up → ${backupDir}`)
    }

    if (preserved.length > 0) {
      // Without this, a user who edited a template and expects `build` to pick
      // up an upstream improvement gets silence and assumes it was applied.
      p.log.info(
        `Left ${preserved.length} existing agent file(s) untouched — agent files are yours to edit.\n  ` +
          `Re-run with --force to regenerate them from the packaged templates (this DESTROYS your edits;\n  ` +
          `a backup is written first).`
      )
    }

    // These are actual outcomes from this invocation. Do not imply that an
    // older, already-completed migration was applied again.
    if (report.skills.applied.length > 0) {
      p.log.success(`Applied skill migration(s): ${report.skills.applied.join(', ')}`)
    }
    if (report.skills.backupDir) {
      p.log.info(`Previous reserved AHK skill content backed up → ${report.skills.backupDir}`)
    }
    if (report.skills.preserved.length > 0 || report.skills.pendingPreservation.length > 0) {
      const paths = [...new Set([...report.skills.preserved, ...report.skills.pendingPreservation])]
      p.log.warn(`Preserved customized skill files for review:\n  ${paths.join('\n  ')}`)
    }
    try {
      const notices = await collectOperationalNotices(cwd, config.provider, { waitForUpdate: true })
      for (const notice of notices) {
        const line = `${notice.message}${notice.command ? ` Run: ${notice.command}` : ''}`
        if (notice.severity === 'warning') p.log.warn(line)
        else p.log.info(line)
      }
    } catch {
      // Reporting is advisory and must never turn a completed build into a failure.
    }
  } catch (err) {
    spinner.stop(pc.red('Build failed'))
    throw err
  }
}
