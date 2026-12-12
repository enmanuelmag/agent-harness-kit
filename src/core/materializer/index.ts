import { ClaudeCodeMaterializer } from './claude-code'
import { CodexCliMaterializer } from './codex-cli'
import { CursorMaterializer } from './cursor'
import { GrokMaterializer } from './grok'
import { OpenCodeMaterializer } from './opencode'
import { OpenCodeV2Materializer } from './opencode-v2'

import type { ReconcileResult, WriteAgentFilesResult } from './scaffold-utils'
import type { WriteSkillsResult } from './scaffold-utils'
import type { HarnessConfig, Provider, ScaffoldOptions } from '@/types'

export interface BuildMaterializerOptions {
  /** Regenerate agent files that already exist, DESTROYING any customization.
   *  A backup of the previous content is written first; if the backup fails,
   *  nothing is overwritten. */
  force?: boolean

}

export interface BuildReport {
  /** What happened to the provider's agent files during this build. */
  agents: WriteAgentFilesResult
  /** What happened to the config-derived files (AGENTS.md, and CLAUDE.md for
   *  claude-code) during this build. Untouched files propagate config changes
   *  automatically; hand-edited files are preserved and reported. */
  derived: ReconcileResult
  /** Actual migration/preservation results from this build, never historical claims. */
  skills: WriteSkillsResult
}

export interface Materializer {
  scaffold(config: HarnessConfig, opts: ScaffoldOptions): Promise<void>
  build(config: HarnessConfig, cwd: string, opts?: BuildMaterializerOptions): Promise<BuildReport>
  migrate(config: HarnessConfig, to: Provider, cwd: string): Promise<void>
  syncPermissions(cwd: string): Promise<void>
}

export function getMaterializer(provider: Provider): Materializer {
  switch (provider) {
    case 'claude-code':
      return new ClaudeCodeMaterializer()
    case 'opencode-v2':
      return new OpenCodeV2Materializer()
    case 'opencode':
      return new OpenCodeMaterializer()
    case 'codex-cli':
      return new CodexCliMaterializer()
    case 'grok-cli':
      return new GrokMaterializer()
    case 'cursor':
      return new CursorMaterializer()
    default:
      throw new Error(`Unknown provider: ${provider as string}`)
  }
}
