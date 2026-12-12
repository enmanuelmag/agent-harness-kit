import {
  capabilityProviders,
  parseCapabilityProvider,
  providerCapabilities,
} from '@/core/provider-capabilities'

export function formatCapabilities(report: ReturnType<typeof providerCapabilities>): string {
  return [
    report.provider,
    ...Object.entries(report.capabilities).map(
      ([key, value]) => `  ${key} [${value.level}] ${value.detail}`
    ),
    '  Manual checks',
    ...report.manualSteps.map((step) => `    - ${step}`),
  ].join('\n')
}

export function runCapabilities(opts: { provider?: string; json?: boolean }): void {
  const providers =
    opts.provider === undefined ? capabilityProviders : [parseCapabilityProvider(opts.provider)]
  const reports = providers.map(providerCapabilities)
  const scope =
    'AHK generated defaults. Verify actual availability and permissions in the running host.'
  console.log(
    opts.json
      ? JSON.stringify({ scope, providers: reports })
      : [scope, ...reports.map(formatCapabilities)].join('\n\n')
  )
}
