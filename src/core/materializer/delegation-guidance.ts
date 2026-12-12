import type { Provider } from '@/types'

export type DelegationAudience = 'engineer' | 'coordination-skill'

export type ProviderDelegationGuidance = {
  invoke: readonly string[]
  sequential: string
  parallel: string
  contextTransfer: string
  waitForCompletion: string
  inspectProgress?: string
}

export const PROVIDER_DELEGATION_GUIDANCE: Readonly<Record<Provider, ProviderDelegationGuidance>> =
  {
    'claude-code': {
      invoke: ['@mention'],
      sequential:
        'Use @<role-name> to delegate to a specific agent. Claude selects the subagent by role name.',
      parallel: 'Launch multiple @mentions in a single message for parallel work.',
      contextTransfer:
        'Pass a self-contained objective, scope, known context, restrictions, and output contract with each @mention.',
      waitForCompletion: 'Wait for each @mention to complete before proceeding to the next step.',
    },
    'opencode-v2': {
      invoke: ['subagent'],
      sequential: 'Use the subagent tool with the named role; start a dependent role only after receiving the prior result.',
      parallel: 'Launch independent roles in background child sessions with distinct deliverables and consolidate every required result.',
      contextTransfer: 'Child sessions have fresh context. Supply objective, scope, known context, restrictions and output contract.',
      waitForCompletion: 'Wait for all required child results before implementation, review or final synthesis.',
    },
    opencode: {
      invoke: ['@mention'],
      sequential:
        'Use @<role-name> to delegate to a specific agent. Child sessions need a self-contained objective.',
      parallel: 'Launch multiple @mentions in a single message for parallel work.',
      contextTransfer:
        'Each child session needs: objective, scope, known context, restrictions, output contract.',
      waitForCompletion: 'Wait for each @mention to complete before proceeding.',
    },
    'codex-cli': {
      invoke: ['subagent delegation', '/agent'],
      sequential:
        'Delegate only bounded, independent work; retain decisions and the final synthesis in the parent thread.',
      parallel:
        'Delegate independent work in parallel when useful, then wait for every delegated result before continuing.',
      contextTransfer:
        'Give every delegated task a self-contained objective, scope, relevant context, restrictions, and output contract.',
      waitForCompletion:
        'Wait for the delegated result, then consolidate its findings in the parent thread.',
      inspectProgress:
        'In the interactive CLI, use /agent to inspect delegated threads when needed.',
    },
    'grok-cli': {
      invoke: ['project subagent', '/tasks'],
      sequential: 'Refer to project-defined subagents by role name.',
      parallel: 'Launch multiple project subagents by role for parallel work.',
      contextTransfer: 'Provide bounded context when delegating to subagents.',
      waitForCompletion: 'Wait for subagent completion before proceeding.',
      inspectProgress: 'Use /tasks to check progress of running subagents.',
    },
    cursor: {
      invoke: ['custom subagent', '/<role-name>'],
      sequential:
        'Delegate to a named custom subagent with /<role-name>, or request that role naturally. Use a dependent role only after the prior result is available.',
      parallel:
        'Launch independent roles in parallel only when their scopes do not overlap. Give each role a distinct deliverable; consolidate every result before making the next shared decision.',
      contextTransfer:
        'Give every subagent a self-contained objective, scope, relevant context, restrictions, and output contract.',
      waitForCompletion:
        'Wait for a delegated result when the next step depends on it. For background parallel work, wait for all required results before synthesis or implementation.',
    },
  } satisfies Record<Provider, ProviderDelegationGuidance>

/**
 * Render a bounded delegation guidance block for the given provider.
 * Skips the `invoke` field (metadata only) and formats each remaining key
 * as a `- Label: value` bullet.
 */
export function renderDelegationGuidance(
  provider: Provider,
  _audience: DelegationAudience = 'engineer'
): string {
  const guidance = PROVIDER_DELEGATION_GUIDANCE[provider]
  if (!guidance) return ''

  const lines: string[] = []
  for (const [key, value] of Object.entries(guidance)) {
    if (key === 'invoke') continue // metadata only
    const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase())
    lines.push(`- ${label}: ${value}`)
  }
  return lines.join('\n')
}
