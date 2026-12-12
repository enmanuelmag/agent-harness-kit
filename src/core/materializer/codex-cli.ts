import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { renderDelegationGuidance } from './delegation-guidance'
import { detectPackageManager } from './detect-package-manager'
import { mergeCodexConfigToml } from './mcp-merge'
import { legacyAgentFiles } from './native-agent-path'
import {
  appendGitignore,
  preflightLegacyRoles,
  reconcileGeneratedFiles,
  stampGenerated,
  writeAgentFiles,
  writeSkills,
} from './scaffold-utils'
import { ensureNativeHealthScaffold } from './scaffold-utils'
import {
  agentConsultantToml,
  agentEngineerAsDefaultToml,
  agentExplorerToml,
  agentReviewerToml,
  agentsMd,
} from './templates'

import type { BuildMaterializerOptions, BuildReport, Materializer } from './index'
import type { AgentFileEntry } from './scaffold-utils'
import type { HarnessConfig, Provider, ScaffoldOptions } from '@/types'

/** User-owned agent files generated for this provider. */
export function codexAgentFiles(config: HarnessConfig): AgentFileEntry[] {
  const vars = { projectName: config.project.name }
  return [
    { relPath: '.codex/agents/default.toml', content: agentEngineerAsDefaultToml(vars, renderDelegationGuidance('codex-cli', 'engineer')) },
    { relPath: '.codex/agents/explorer.toml', content: agentExplorerToml(vars) },
    { relPath: '.codex/agents/consultant.toml', content: agentConsultantToml(vars) },
    { relPath: '.codex/agents/reviewer.toml', content: agentReviewerToml(vars) },
  ]
}

export class CodexCliMaterializer implements Materializer {
  async scaffold(config: HarnessConfig, opts: ScaffoldOptions): Promise<void> {
    const { cwd } = opts
    preflightLegacyRoles(cwd, legacyAgentFiles('codex-cli'))

    const write = (relPath: string, content: string, mode?: number) => {
      const abs = join(cwd, relPath)
      mkdirSync(resolve(abs, '..'), { recursive: true })
      writeFileSync(abs, content, { encoding: 'utf8', mode })
    }

    // AGENTS.md — fresh project, write unconditionally, but STAMP the provenance
    // marker so the first `ahk build` recognizes it as our own output (a
    // markerless file would look human-edited and freeze config propagation).
    write('AGENTS.md', stampGenerated(agentsMd(config)))

    ensureNativeHealthScaffold(cwd)

    // .codex/agents/ — user-owned: create when missing, never overwrite
    writeAgentFiles(cwd, codexAgentFiles(config))

    // Merge MCP configuration while preserving native project settings.
    mergeCodexConfigToml(
      join(cwd, '.codex/config.toml'),
      config.tools.mcp.port,
      cwd,
      detectPackageManager(cwd)
    )

    appendGitignore(cwd)
    writeSkills(cwd, '.agents/skills', renderDelegationGuidance('codex-cli', 'coordination-skill'))
  }

  async build(
    config: HarnessConfig,
    cwd: string,
    opts: BuildMaterializerOptions = {}
  ): Promise<BuildReport> {
    preflightLegacyRoles(cwd, legacyAgentFiles('codex-cli'), opts.force)
    // AGENTS.md is DERIVED FROM CONFIG. Reconcile against the provenance marker:
    // untouched files propagate config changes, hand-edited files are preserved
    // (and reported), --force regenerates after backing up.
    const derived = reconcileGeneratedFiles(
      cwd,
      [{ relPath: 'AGENTS.md', content: agentsMd(config) }],
      { force: opts.force, backupRoot: join(cwd, config.storage.dir, 'backups') }
    )

    const agents = writeAgentFiles(cwd, codexAgentFiles(config), {
      force: opts.force,
      backupRoot: join(cwd, config.storage.dir, 'backups'),
      retire: legacyAgentFiles('codex-cli'),
    })

    // Re-detecting on every build self-corrects the command if the user
    // switched package managers since `ahk init` — no migration flag needed.
    mergeCodexConfigToml(
      join(cwd, '.codex/config.toml'),
      config.tools.mcp.port,
      cwd,
      detectPackageManager(cwd)
    )
    const skills = writeSkills(
      cwd,
      '.agents/skills',
      renderDelegationGuidance('codex-cli', 'coordination-skill')
    )

    return { agents, derived, skills }
  }

  async migrate(config: HarnessConfig, _to: Provider, _cwd: string): Promise<void> {
    void config
  }

  async syncPermissions(_cwd: string): Promise<void> {
    console.log('  Permissions sync not needed for codex-cli — skipping')
  }
}
