import { lstatSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { checkProject } from '@/commands/check'

import { detectEnvironment } from './detect-environment'
import { safePath } from './maintenance/plans'
import { pkg } from './package-data'
import { capabilityProviders, providerCapabilities } from './provider-capabilities'

import type { EnvironmentReport } from './dashboard-environment-types'
import type { HarnessDB } from './db'
import type { HarnessConfig } from '@/types'

function generationBackups(cwd: string): string[] {
  const root = safePath(cwd, join(cwd, '.harness', 'backups'))
  if (!lstatSync(root, { throwIfNoEntry: false })) return []
  return readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^generation-[0-9TZ._:-]+-[a-f0-9-]{36}$/.test(entry.name))
    .filter(entry => lstatSync(join(root, entry.name, 'manifest.json'), { throwIfNoEntry: false })?.isFile())
    .map(entry => entry.name)
    .sort().reverse()
}

// Use the settings already loaded at startup. Inspecting this view must never
// import a project config, open a second database, or start an external process.
export async function environmentReport(
  cwd: string,
  config: HarnessConfig,
  db: HarnessDB,
  taskId?: number
): Promise<EnvironmentReport> {
  const configured = config.providers ?? [config.provider]
  const warnings: string[] = []
  const diagnostics = configured.map((provider): EnvironmentReport['diagnostics'][number] => {
    try {
      const { ok, findings } = checkProject(cwd, { ...config, provider })
      const status = !ok ? 'failed' : findings.length ? 'warning' : 'current'
      return { provider, status, findings }
    } catch {
      warnings.push(`Cannot check ${provider}. Run ahk check locally and inspect the generation state.`)
      return { provider, status: 'unknown', findings: [] }
    }
  })
  let backups: string[] = []
  try {
    backups = generationBackups(cwd)
  } catch {
    warnings.push('Backup inventory unavailable. Check .harness/backups locally.')
  }

  const rules = config.architecture?.rules ?? []
  let taskIds: number[] = []
  let selectedTask: number | null = null
  let evidence: Awaited<ReturnType<HarnessDB['getArchitectureEvidence']>> = []
  let unavailable = false
  if (rules.length) {
    try {
      await db.reconnect()
      const tasks = await db.getTasks()
      taskIds = tasks.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(task => task.id)
      selectedTask = taskId === undefined ? taskIds[0] ?? null : taskIds.find(id => id === taskId) ?? null
      if (selectedTask !== null) evidence = await db.getArchitectureEvidence(selectedTask)
      else if (taskId !== undefined) warnings.push('Task unavailable. Select another task.')
    } catch {
      unavailable = true
      warnings.push('Rule evidence unavailable. Check the project database and refresh.')
    }
  }
  return {
    version: pkg.version,
    primary: config.provider,
    configured,
    diagnostics,
    inventory: detectEnvironment(cwd),
    capabilities: capabilityProviders.map(providerCapabilities),
    backups,
    warnings,
    taskIds,
    selectedTask,
    rules: rules.map(({ id, severity, requiresReview }) => {
      const result = evidence.find(row => row.ruleId === id)
      const mandatory = severity === 'error'
      return {
        id, mandatory, review: !!requiresReview,
        status: !mandatory ? 'advisory' : unavailable ? 'unavailable' : result?.status ?? 'pending',
        actionId: mandatory ? result?.actionId ?? null : null,
      }
    }),
  }
}
