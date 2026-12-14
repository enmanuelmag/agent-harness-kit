import { PROVIDER_DELEGATION_GUIDANCE } from './materializer/delegation-guidance'

import type { Provider } from '@/types'

interface Projection {
  root: string
  mcp: string
  permissions: string
  restriction: string
  guidance: string
}

// These are AHK's generated defaults. Local edits, host versions, project trust and
// administrator policy can change the effective permissions of a running session.
const projections: Record<Provider, Projection> = {
  'claude-code': {
    root: '.claude',
    mcp: '.mcp.json',
    permissions: 'Review MCP tool approvals in .claude/settings.local.json.',
    restriction: 'disallowedTools excludes Write and Edit. Shell access can still modify files.',
    guidance: 'Check project MCP approval and review Bash access in Claude Code.',
  },
  'codex-cli': {
    root: '.codex',
    mcp: '.codex/config.toml',
    permissions: 'Review sandbox_mode in each generated TOML and the active project policy.',
    restriction: 'All roles use danger-full-access. Read-only behavior depends on instructions.',
    guidance:
      'Check project trust and configure a restrictive sandbox before requiring enforced read-only access. AGENTS.md defines Engineer in the primary session. Only specialists have agent files.',
  },
  cursor: {
    root: '.cursor',
    mcp: '.cursor/mcp.json',
    permissions: 'Review project tool rules in .cursor/permissions.json.',
    restriction: 'Specialists receive the native readonly flag.',
    guidance:
      'Enable the project MCP server in Cursor and verify readonly behavior in a specialist session.',
  },
  'grok-cli': {
    root: '.grok',
    mcp: '.grok/config.toml',
    permissions: 'Check each specialist tools allowlist and host approval rules.',
    restriction: 'The specialist tool allowlist excludes Write and Edit but includes Bash.',
    guidance: 'Review Bash access and verify MCP tool discovery in Grok Build.',
  },
  opencode: {
    root: '.opencode',
    mcp: 'opencode.json',
    permissions: 'Check each role’s permission mapping in .opencode/agents/.',
    restriction: 'permission.edit denies direct file edits. Shell commands can still write.',
    guidance: 'Verify v1 is active and review shell permissions. V1 and V2 share paths.',
  },
  'opencode-v2': {
    root: '.opencode',
    mcp: 'opencode.json or an existing project OpenCode JSON/JSONC config',
    permissions: 'Check the permissions mapping and shell exceptions in .opencode/agents/.',
    restriction:
      'Specialists deny edits and restrict shell commands. Reviewer checks may create artifacts.',
    guidance:
      'Verify V2 is active and check mcp.servers.agent-harness-kit. Resolve conflicting V1/V2 project files before migrating.',
  },
}

export const capabilityProviders = Object.keys(projections) as Provider[]

export function parseCapabilityProvider(name: string): Provider {
  const provider = capabilityProviders.find((value) => value === name)
  if (!provider)
    throw new Error(`Unknown provider "${name}". Choose ${capabilityProviders.join(', ')}.`)
  return provider
}

type Level = 'native' | 'partial' | 'instruction-only' | 'unsupported'

function capability(level: Level, detail: string) {
  return { level, detail }
}

export function providerCapabilities(provider: Provider) {
  const { root, mcp, permissions, restriction, guidance } = projections[provider]
  const delegation = PROVIDER_DELEGATION_GUIDANCE[provider]
  const access =
    provider === 'codex-cli' ? 'instruction-only' : provider === 'cursor' ? 'native' : 'partial'
  return {
    provider,
    capabilities: {
      subagents: capability('native', `${root}/agents/ via ${delegation.invoke.join(', ')}`),
      skills: capability('native', `${provider === 'codex-cli' ? '.agents' : root}/skills/`),
      mcp: capability('native', mcp),
      notificationHooks:
        provider === 'grok-cli'
          ? capability(
              'unsupported',
              'AHK has no Grok notification adapter. Use task status to monitor progress.'
            )
          : capability(
              'native',
              'Optional. Check ahk notifications status before installing hooks.'
            ),
      permissions: capability('native', permissions),
      readOnlyAgents: capability(access, restriction),
      parallelDelegation: capability('instruction-only', delegation.parallel),
      independentReview: capability(
        'partial',
        'AHK checks recorded verdicts. Use a separate Reviewer session and leave required reviews open if unavailable.'
      ),
    },
    manualSteps: [
      guidance,
      'Confirm delegation is enabled in the host. Run ahk doctor, reload the provider and test the MCP connection in the host.',
    ],
  }
}
