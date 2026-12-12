import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { renderDelegationGuidance } from './delegation-guidance'
import { detectPackageManager } from './detect-package-manager'
import { mergeCursorMcpJson, mergeCursorPermissionsJson } from './mcp-merge'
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
  translateFrontmatterForCursor,
} from './templates'

import type { BuildMaterializerOptions, BuildReport, Materializer } from './index'
import type { AgentFileEntry } from './scaffold-utils'
import type { HarnessConfig, Provider, ScaffoldOptions } from '@/types'

export function cursorAgentFiles(config: HarnessConfig, capabilityHints = ''): AgentFileEntry[] {
  const projectName = config.project.name
  return [
    { relPath: '.cursor/agents/engineer.md', content: translateFrontmatterForCursor(agentEngineer({ projectName }, capabilityHints, renderDelegationGuidance('cursor', 'engineer')), 'engineer') },
    { relPath: '.cursor/agents/explorer.md', content: translateFrontmatterForCursor(agentExplorer({ projectName }, capabilityHints), 'explorer') },
    { relPath: '.cursor/agents/consultant.md', content: translateFrontmatterForCursor(agentConsultant({ projectName }, capabilityHints), 'consultant') },
    { relPath: '.cursor/agents/reviewer.md', content: translateFrontmatterForCursor(agentReviewer({ projectName }, capabilityHints), 'reviewer') },
  ]
}

export class CursorMaterializer implements Materializer {
  async scaffold(config: HarnessConfig, opts: ScaffoldOptions): Promise<void> {
    const { cwd } = opts
    preflightLegacyRoles(cwd, legacyAgentFiles('cursor'))
    const hints = buildCapabilityHints('cursor')
    const write = (relPath: string, content: string, mode?: number) => {
      const abs = join(cwd, relPath)
      mkdirSync(resolve(abs, '..'), { recursive: true })
      writeFileSync(abs, content, { encoding: 'utf8', mode })
    }
    write('AGENTS.md', stampGenerated(agentsMd(config, hints)))
    ensureNativeHealthScaffold(cwd)
    writeAgentFiles(cwd, cursorAgentFiles(config, hints))
    mergeCursorMcpJson(
      join(cwd, '.cursor/mcp.json'),
      config.tools.mcp.port,
      cwd,
      detectPackageManager(cwd)
    )
    mergeCursorPermissionsJson(join(cwd, '.cursor/permissions.json'))
    appendGitignore(cwd)
    writeSkills(cwd, '.cursor/skills', renderDelegationGuidance('cursor', 'coordination-skill'))
  }

  async build(
    config: HarnessConfig,
    cwd: string,
    opts: BuildMaterializerOptions = {}
  ): Promise<BuildReport> {
    preflightLegacyRoles(cwd, legacyAgentFiles('cursor'), opts.force)
    const hints = buildCapabilityHints('cursor')
    const derived = reconcileGeneratedFiles(
      cwd,
      [{ relPath: 'AGENTS.md', content: agentsMd(config, hints) }],
      { force: opts.force, backupRoot: join(cwd, config.storage.dir, 'backups') }
    )
    const agents = writeAgentFiles(cwd, cursorAgentFiles(config, hints), {
      force: opts.force,
        retire: legacyAgentFiles('cursor'),
      backupRoot: join(cwd, config.storage.dir, 'backups'),
    })
    mergeCursorMcpJson(
      join(cwd, '.cursor/mcp.json'),
      config.tools.mcp.port,
      cwd,
      detectPackageManager(cwd)
    )
    mergeCursorPermissionsJson(join(cwd, '.cursor/permissions.json'))
    const skills = writeSkills(
      cwd,
      '.cursor/skills',
      renderDelegationGuidance('cursor', 'coordination-skill')
    )
    return { agents, derived, skills }
  }

  async migrate(config: HarnessConfig, _to: Provider, _cwd: string): Promise<void> {
    void config
  }
  async syncPermissions(_cwd: string): Promise<void> {
    console.log(
      '  Permissions sync not needed for cursor — readonly is materialized with agent files'
    )
  }
}
