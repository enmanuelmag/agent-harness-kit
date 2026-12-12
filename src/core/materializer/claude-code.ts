import { join } from 'path'

import { write } from '@/utils/file'

import { renderDelegationGuidance } from './delegation-guidance'
import { detectPackageManager } from './detect-package-manager'
import {
  mergeClaudeMcpJson,
  mergeClaudeSettingsJson,
  mergeClaudeSettingsLocalJson,
} from './mcp-merge'
import { legacyAgentFiles } from './native-agent-path'
import { buildCapabilityHints } from './provider-research-capabilities'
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
  agentConsultant,
  agentEngineer,
  agentExplorer,
  agentReviewer,
  agentsMd,
  claudeMd,
  translateFrontmatterForClaudeCode,
} from './templates'

import type { BuildMaterializerOptions, BuildReport, Materializer } from './index'
import type { AgentFileEntry } from './scaffold-utils'
import type { HarnessConfig, Provider, ScaffoldOptions } from '@/types'

/** User-owned agent files generated for this provider. */
export function claudeAgentFiles(config: HarnessConfig, capabilityHints = ''): AgentFileEntry[] {
  const projectName = config.project.name
  return [
    { relPath: '.claude/agents/engineer.md', content: translateFrontmatterForClaudeCode(agentEngineer({ projectName }, capabilityHints, renderDelegationGuidance('claude-code', 'engineer')), 'engineer') },
    { relPath: '.claude/agents/explorer.md', content: translateFrontmatterForClaudeCode(agentExplorer({ projectName }, capabilityHints), 'explorer') },
    { relPath: '.claude/agents/consultant.md', content: translateFrontmatterForClaudeCode(agentConsultant({ projectName }, capabilityHints), 'consultant') },
    { relPath: '.claude/agents/reviewer.md', content: translateFrontmatterForClaudeCode(agentReviewer({ projectName }, capabilityHints), 'reviewer') },
  ]
}

export class ClaudeCodeMaterializer implements Materializer {
  async scaffold(config: HarnessConfig, opts: ScaffoldOptions): Promise<void> {
    const { cwd } = opts
    preflightLegacyRoles(cwd, legacyAgentFiles('claude-code'))
    const capabilityHints = buildCapabilityHints('claude-code')

    // AGENTS.md and CLAUDE.md — fresh project, write unconditionally, but STAMP
    // the provenance marker so the first `ahk build` recognizes these as our own
    // output and keeps propagating config changes (a markerless file would be
    // treated as human-edited and frozen from day one).
    write(cwd, 'AGENTS.md', stampGenerated(agentsMd(config, capabilityHints)))
    write(cwd, 'CLAUDE.md', stampGenerated(claudeMd(config, capabilityHints)))

    ensureNativeHealthScaffold(cwd)

    // .claude/agents/ — user-owned: create when missing, never overwrite
    writeAgentFiles(cwd, claudeAgentFiles(config, capabilityHints))

    // .mcp.json — MERGE, never overwrite whole file. Detect the project's
    // package manager fresh from cwd so the spawned command matches npm/pnpm/yarn.
    mergeClaudeMcpJson(
      join(cwd, '.mcp.json'),
      config.tools.mcp.port,
      cwd,
      detectPackageManager(cwd)
    )
    // .claude/settings.json — default to `agent: "engineer"` (the official Claude Code default-agent field)
    mergeClaudeSettingsJson(join(cwd, '.claude/settings.json'))
    // .claude/settings.local.json — merge MCP tool permissions
    mergeClaudeSettingsLocalJson(join(cwd, '.claude/settings.local.json'))

    // .gitignore additions
    appendGitignore(cwd)
    writeSkills(
      cwd,
      '.claude/skills',
      renderDelegationGuidance('claude-code', 'coordination-skill')
    )
  }

  async build(
    config: HarnessConfig,
    cwd: string,
    opts: BuildMaterializerOptions = {}
  ): Promise<BuildReport> {
    preflightLegacyRoles(cwd, legacyAgentFiles('claude-code'), opts.force)
    const capabilityHints = buildCapabilityHints('claude-code')

    // AGENTS.md and CLAUDE.md are DERIVED FROM CONFIG. Reconcile against the
    // provenance marker: untouched files propagate config changes automatically,
    // hand-edited files are preserved (and reported), --force regenerates them
    // after backing up. See reconcileGeneratedFiles in scaffold-utils.
    const derived = reconcileGeneratedFiles(
      cwd,
      [
        { relPath: 'AGENTS.md', content: agentsMd(config, capabilityHints) },
        { relPath: 'CLAUDE.md', content: claudeMd(config, capabilityHints) },
      ],
      { force: opts.force, backupRoot: join(cwd, config.storage.dir, 'backups') }
    )

    // Preserve user-owned agent files unless forced regeneration is requested.
    const agents = writeAgentFiles(
      cwd,
      claudeAgentFiles(config, capabilityHints),
      {
        force: opts.force,
        retire: legacyAgentFiles('claude-code'),
        backupRoot: join(cwd, config.storage.dir, 'backups'),
      }
    )

    // MCP config: always merge. Re-detecting the package manager on every
    // build means a stale/hardcoded command self-corrects the next time the
    // user runs `ahk build`, even if they switched package managers after
    // the initial `ahk init` — no separate migration flag needed.
    mergeClaudeMcpJson(
      join(cwd, '.mcp.json'),
      config.tools.mcp.port,
      cwd,
      detectPackageManager(cwd)
    )
    mergeClaudeSettingsJson(join(cwd, '.claude/settings.json'))
    mergeClaudeSettingsLocalJson(join(cwd, '.claude/settings.local.json'))
    const skills = writeSkills(
      cwd,
      '.claude/skills',
      renderDelegationGuidance('claude-code', 'coordination-skill')
    )

    return { agents, derived, skills }
  }

  async migrate(config: HarnessConfig, _to: Provider, _cwd: string): Promise<void> {
    void config
    // Migration from claude-code is handled by the target materializer
  }

  /**
   * No-op by design.
   *
   * This used to rewrite the `tools:` frontmatter block of every agent file,
   * re-injecting the canonical `mcp__agent-harness-kit__*` allowlist. Agent
   * files no longer declare `tools` at all: they inherit the full tool set
   * (Task and every MCP tool included) and express restrictions as a
   * `disallowedTools` denylist instead.
   *
   * Keeping the old rewrite alive would be actively harmful — on a project
   * upgraded from an older version, whose agent files still carry a legacy
   * `tools:` block, it would re-inject the allowlist and silently undo the
   * migration on exactly the files that most need it. Run `ahk build` to
   * regenerate agent files in the current shape.
   */
  async syncPermissions(_cwd: string): Promise<void> {
    console.log('  Agent files inherit tools and declare a disallowedTools denylist —')
    console.log('  there is no permission allowlist to sync. Run `ahk build` to regenerate them.')
  }
}
