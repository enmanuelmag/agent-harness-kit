import { renderDelegationGuidance } from './delegation-guidance'
import { retiredEngineerPath } from './native-agent-path'
import { buildCapabilityHints } from './provider-research-capabilities'
import {
  agentEngineer,
  agentEngineerAsDefaultToml,
  translateFrontmatterForCursor,
  translateFrontmatterForGrok,
} from './templates'

import type { Provider } from '@/types'

/** Reconstruct the 4.0/4.1.0 definition even in checkouts without local generation state. */
export function retiredEngineer(provider: Provider, projectName: string) {
  const path = retiredEngineerPath(provider)
  if (!path) return
  const guidance = renderDelegationGuidance(provider)
  const vars = { projectName }
  const content =
    provider === 'codex-cli'
      ? agentEngineerAsDefaultToml(vars, guidance)
      : provider === 'cursor'
        ? translateFrontmatterForCursor(
            agentEngineer(vars, buildCapabilityHints(provider), guidance),
            'engineer'
          )
        : translateFrontmatterForGrok(agentEngineer(vars, '', guidance), 'engineer')
  // Some installations inherited Codex sandbox settings and omitted this line.
  // Match the complete file in either form. Never strip arbitrary settings.
  const variants = [content]
  if (provider === 'codex-cli')
    variants.push(content.replace('sandbox_mode = "danger-full-access"\n', ''))
  function matches(local: Buffer) {
    return variants.some(text =>
      local.equals(Buffer.from(text)) || local.equals(Buffer.from(text.replaceAll('\n', '\r\n')))
    )
  }
  return { path, content, matches }
}
