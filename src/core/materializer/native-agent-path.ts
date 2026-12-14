import { ACTIVE_ROLES } from '../roles'

import type { Provider } from '@/types'

/** Only hosts with a native primary selector need an Engineer definition. */
export function nativeRoles(provider: string) {
  return ACTIVE_ROLES.filter(role => role !== 'engineer' || !usesMainGuide(provider))
}

export function usesMainGuide(provider: string) {
  return retiredEngineerPath(provider) !== undefined
}

export function retiredEngineerPath(provider: string) {
  switch (provider) {
    case 'codex-cli': return '.codex/agents/default.toml'
    case 'cursor': return '.cursor/agents/engineer.md'
    case 'grok-cli': return '.grok/agents/engineer.md'
  }
}

export function nativeAgentFilename(provider: Provider | string, role: string): string {
  return `${role}${provider === 'codex-cli' ? '.toml' : '.md'}`
}

/** Legacy paths that must be reviewed before v4 role generation. */
export function legacyAgentFiles(provider: Provider | string): string[] {
  const directory = provider === 'codex-cli' ? '.codex' : provider === 'claude-code' ? '.claude' : provider === 'cursor' ? '.cursor' : provider === 'grok-cli' ? '.grok' : '.opencode'
  const extension = provider === 'codex-cli' ? 'toml' : 'md'
  return [`${directory}/agents/lead.${extension}`, `${directory}/agents/builder.${extension}`]
}
