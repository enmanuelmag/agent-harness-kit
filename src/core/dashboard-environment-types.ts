/** Public, read-only dashboard payload. Keep command text, raw settings, hashes,
 * rule descriptions, database paths, and task bodies out of this boundary. */
export interface EnvironmentReport {
  version: string
  primary: string
  configured: string[]
  inventory: {
    providers: string[]
    configs: string[]
    instructions: string[]
    agents: string[]
    skills: string[]
    servers: { name: string; path: string }[]
    warnings: string[]
  }
  diagnostics: {
    provider: string
    status: 'unknown' | 'failed' | 'warning' | 'current'
    findings: { path: string; status: string; level: 'warning' | 'error'; remedy: string }[]
  }[]
  capabilities: {
    provider: string
    capabilities: Record<string, { level: string; detail: string }>
    manualSteps: string[]
  }[]
  rules: {
    id: string
    mandatory: boolean
    review: boolean
    status: 'passed' | 'failed' | 'pending' | 'unavailable' | 'advisory'
    actionId: number | null
  }[]
  taskIds: number[]
  selectedTask: number | null
  backups: string[]
  warnings: string[]
}
