import type { AgentName, TaskExecutionMode } from '@/types'

export function isImplementationAgent(agent: string): boolean {
  return agent === 'engineer' || agent === 'builder' ||
    (agent.startsWith('custom:') && agent !== 'custom:review-policy' && agent !== 'custom:architecture-health')
}

/** The policy is intentionally independent of MCP. It is also used by CLI and
 * dashboard callers through HarnessDB, so prompts cannot bypass it. */
export function canStartAction(mode: TaskExecutionMode, agent: AgentName): boolean {
  if (agent === 'custom:review-policy' || agent === 'custom:architecture-health') return false
  if (mode === 'normal' || mode === 'repair') return true
  return !isImplementationAgent(agent)
}

export function actionDeniedMessage(mode: TaskExecutionMode, agent: AgentName): string {
  if (agent === 'custom:architecture-health') return 'Architecture evidence is reserved for native health checks.'
  if (agent === 'custom:review-policy') return 'The review policy actor is reserved for tasks.review.require.'
  return (
    `Cannot start ${agent} work while task execution mode is '${mode}'. ` +
    `Only diagnostic roles may work while blocked/checking/verifying; begin an audited repair to authorize implementation.`
  )
}
