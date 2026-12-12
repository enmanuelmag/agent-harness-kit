import { existsSync } from 'node:fs'
import { join } from 'node:path'
import pc from 'picocolors'

import { loadConfig } from '@/core/config'
import { getDoctorStatus } from '@/core/doctor'
import { legacyAgentFiles } from '@/core/materializer/native-agent-path'
import { collectOperationalNotices } from '@/core/operational-notices'

import { normalizeDatabaseDiagnostics } from '../core/database-diagnostics'
import { openDB, resolveSqlitePath } from '../core/db'

import type { AgentStatus, SkillStatus } from '@/core/doctor'

// ─── Formatting helpers ───────────────────────────────────────────────────────

function ok(label: string, detail: string): void {
  console.log(`  ${pc.cyan(label.padEnd(16))}${pc.green('[✓]')} ${detail}`)
}

function warn(label: string, detail: string, hint?: string): void {
  console.log(`  ${pc.cyan(label.padEnd(16))}${pc.yellow('[!]')} ${detail}`)
  if (hint) {
    console.log(`  ${''.padEnd(16)}    ${pc.dim(hint)}`)
  }
}

function neutral(label: string, detail: string): void {
  console.log(`  ${pc.cyan(label.padEnd(16))}${pc.dim('[~]')} ${detail}`)
}

// ─── Section formatters ───────────────────────────────────────────────────────

function printLibSection(lib: { current: string; latest: string | null; outdated: boolean }): void {
  if (lib.latest === null) {
    neutral('lib version', `${lib.current} (unknown — could not reach npm registry)`)
  } else if (lib.outdated) {
    warn(
      'lib version',
      `${lib.current} → ${lib.latest} available`,
      `run: npm i @cardor/agent-harness-kit@latest && ahk build`
    )
  } else {
    ok('lib version', `${lib.current} (up to date)`)
  }
}

function printAgentsSection(agents: AgentStatus[]): void {
  if (agents.length === 0) {
    warn('agent files', 'no config found — run: ahk init')
    return
  }

  // Existence only — a customised agent file is a supported state, not drift.
  const missing = agents.filter((a) => a.status === 'missing')

  if (missing.length === 0) {
    ok('agent files', 'all present')
    return
  }

  for (const agent of missing) {
    warn('agent files', `${agent.name} missing`, 'run: ahk build')
  }
}

function printSkillsSection(skills: SkillStatus[]): void {
  if (skills.length === 0) {
    warn('harness skills', 'no config found — run: ahk init')
    return
  }

  const issues = skills.filter((s) => s.status !== 'ok')
  if (issues.length === 0) {
    ok('harness skills', 'all present and up to date')
    return
  }

  for (const skill of issues) {
    const detail = skill.status === 'missing' ? `${skill.name} missing` : `${skill.name} outdated`
    warn('harness skills', detail, 'run: ahk build')
  }
}

// ─── Main command ─────────────────────────────────────────────────────────────

export async function runDoctor(cwd: string, opts: { db?: boolean } = {}): Promise<void> {
  // Check for config first so we can give a helpful upfront message
  let configFound = true
  let config: Awaited<ReturnType<typeof loadConfig>> | undefined
  try {
    config = await loadConfig(cwd)
  } catch {
    configFound = false
  }

  console.log('')
  console.log(pc.bold(`● ahk doctor ` + '─'.repeat(44)))
  console.log('')

  if (opts.db) {
    let db: Awaited<ReturnType<typeof openDB>> | undefined
    try {
      const config = await loadConfig(cwd)
      if (!normalizeDatabaseDiagnostics(config.databaseDiagnostics).enabled) {
        process.stderr.write('[agent-harness-kit] Database diagnostics are disabled.\n')
      } else if (config.database.type === 'sqlite' && !existsSync(resolveSqlitePath(config, cwd))) {
        process.stderr.write('[agent-harness-kit] Optional database diagnostics are unavailable: SQLite file does not exist.\n')
      } else {
        db = await openDB(config, cwd, undefined, { initializeSchema: false })
        const notice = await db.databaseDiagnosticNotice()
        process.stderr.write(`[agent-harness-kit] ${notice.message} ${JSON.stringify(notice.details ?? {})}\n`)
      }
    } catch {
      process.stderr.write('[agent-harness-kit] Optional database diagnostics are unavailable.\n')
    } finally {
      try { await db?.close() } catch { /* optional diagnostic cleanup */ }
    }
  }
  const status = await getDoctorStatus(cwd)

  printLibSection(status.lib)

  if (!configFound) {
    console.log('')
    warn('config', 'no agent-harness-kit.config found', 'run: ahk init')
    console.log('')
    return
  }

  console.log('')
  const legacy = config
    ? legacyAgentFiles(config.provider).filter((path) => existsSync(join(cwd, path)))
    : []
  if (legacy.length) {
    warn(
      'v3 agents',
      legacy.join(', '),
      'Review local agent edits and native defaults. Use ahk build --force only when ready to back up and replace the agent files.'
    )
  } else {
    printAgentsSection(status.agents)
  }

  console.log('')
  printSkillsSection(status.skills)
  if (status.opencodeV2) {
    neutral('OpenCode V2', `config: ${status.opencodeV2.configPath ?? 'unresolved'}; runtime: ${status.opencodeV2.runtimeVersion ?? 'unavailable'}; live integration not verified by doctor`)
    for (const issue of status.opencodeV2.issues) warn('OpenCode V2', issue)
  }

  if (config) {
    try {
      const notices = await collectOperationalNotices(cwd, config.provider, {
        waitForUpdate: true,
        doctor: true,
      })
      for (const notice of notices)
        warn('notice', notice.message, notice.command ? `run: ${notice.command}` : undefined)
    } catch {
      // Doctor's established diagnostics remain useful if optional notices fail.
    }
  }

  console.log('')
}
