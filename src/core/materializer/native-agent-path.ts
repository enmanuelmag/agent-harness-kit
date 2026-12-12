import type { Provider } from '@/types'

/** Keep harness role identities stable while projecting provider-native names. */
export function nativeAgentName(provider: string, role: string): string {
  return provider === 'codex-cli' && role === 'engineer' ? 'default' : role
}

export function nativeAgentFilename(provider: Provider | string, role: string): string {
  return `${nativeAgentName(provider, role)}${provider === 'codex-cli' ? '.toml' : '.md'}`
}

/** Legacy paths that must be reviewed before v4 role generation. */
export function legacyAgentFiles(provider: Provider | string): string[] {
  const directory = provider === 'codex-cli' ? '.codex' : provider === 'claude-code' ? '.claude' : provider === 'cursor' ? '.cursor' : provider === 'grok-cli' ? '.grok' : '.opencode'
  const extension = provider === 'codex-cli' ? 'toml' : 'md'
  return [`${directory}/agents/lead.${extension}`, `${directory}/agents/builder.${extension}`]
}
