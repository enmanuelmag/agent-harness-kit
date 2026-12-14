import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { loadConfig, selectedProviders } from '@/core/config'
import { detectEnvironment, projectMcpPaths } from '@/core/detect-environment'
import { checkSkills, getProviderSkillsDir } from '@/core/doctor'
import { generationPlan } from '@/core/generation-state'
import { safePath } from '@/core/maintenance/plans'
import { legacyAgentFiles } from '@/core/materializer/native-agent-path'
import { parseOpenCodeConfig } from '@/core/materializer/opencode-v2-config'
import { retiredEngineer } from '@/core/materializer/retired-engineer'

import type { HarnessConfig } from '@/types'

// Inspect only the transport shape. The report never contains native commands or arguments.
function validTransport(path: string, provider: HarnessConfig['provider']) {
  const text = readFileSync(path, 'utf8')
  if (path.endsWith('.toml')) {
    const section = text
      .split(/(?=^\s*\[)/m)
      .find((line) => /^\s*\[\s*mcp_servers\s*\.\s*["']?agent-harness-kit["']?\s*\]/.test(line))
    return (
      !!section &&
      /^\s*(command|url)\s*=\s*["'][^"'\r\n]+["']/m.test(section) &&
      !/^\s*enabled\s*=\s*false/m.test(section)
    )
  }
  const openCode = provider === 'opencode' || provider === 'opencode-v2'
  const data = openCode ? parseOpenCodeConfig(text, path) : JSON.parse(text)
  const servers = openCode
    ? provider === 'opencode-v2'
      ? data.mcp?.servers
      : data.mcp
    : data.mcpServers
  const server = servers?.['agent-harness-kit']
  if (!server || server.enabled === false) return false
  const nonempty = (value: unknown) => typeof value === 'string' && value.trim().length > 0
  if (nonempty(server.url)) return true
  if (openCode)
    return (
      Array.isArray(server.command) && server.command.length > 0 && server.command.every(nonempty)
    )
  return (
    nonempty(server.command) &&
    (server.args === undefined ||
      (Array.isArray(server.args) && server.args.every((v: unknown) => typeof v === 'string')))
  )
}

export function checkProject(cwd: string, config: HarnessConfig) {
  const provider = config.provider
  const findings: { path: string; status: string; level: 'warning' | 'error'; remedy: string }[] =
    []
  const generation = generationPlan(cwd, config)
  for (const { path, status, generatedHash } of generation.inspect()) {
    if (status === 'customized' && generation.files[path]?.generatedHash !== generatedHash) {
      findings.push({
        path,
        status: 'needs-reconciliation',
        level: 'error',
        remedy:
          'Both local instructions and the template changed. Inspect ahk upgrade --diff before merging.',
      })
      continue
    }
    if (status === 'current') continue
    const manual = status === 'customized' || status === 'unverified'
    findings.push({
      path,
      status,
      level: manual ? 'warning' : 'error',
      remedy: manual
        ? 'Review local instructions. AHK preserves this file.'
        : status === 'missing'
          ? 'Run ahk sync to restore the missing file.'
          : 'Compare with the current template and back up customizations before regenerating.',
    })
  }
  const retired = retiredEngineer(provider, config.project.name)
  if (retired && existsSync(safePath(cwd, join(cwd, retired.path)))) {
    const generated = retired.matches(readFileSync(join(cwd, retired.path)))
    findings.push({
      path: retired.path,
      status: generated ? 'duplicate-engineer' : 'unverified',
      level: generated ? 'error' : 'warning',
      remedy: generated
        ? 'Run ahk upgrade to retire this generated duplicate.'
        : 'Review this custom agent. Keep it if unrelated to the main Engineer.',
    })
  }
  for (const path of legacyAgentFiles(provider)) {
    if (existsSync(join(cwd, path)))
      findings.push({
        path,
        status: 'legacy',
        level: 'error',
        remedy: 'Back up legacy instructions and migrate them to Engineer before syncing.',
      })
  }
  for (const { name, status } of checkSkills(cwd, provider)) {
    if (status === 'ok') continue
    const resource = /[\\/]/.test(name) ? name : join(name, 'SKILL.md')
    const path = join(getProviderSkillsDir(provider), resource)
    findings.push({
      path,
      status,
      level: 'error',
      remedy: 'Review reserved skill edits and run ahk sync.',
    })
  }
  if (config.tools.mcp.enabled) {
    const paths = projectMcpPaths(provider)
    const { servers } = detectEnvironment(cwd)
    const matches = servers.filter(
      (server) => paths.includes(server.path) && server.name === 'agent-harness-kit'
    )
    if (
      matches.length > 1 ||
      matches.some((server) => !validTransport(join(cwd, server.path), provider))
    ) {
      findings.push({
        path: matches.map((server) => server.path).join(' | '),
        status: 'mcp-invalid',
        level: 'error',
        remedy:
          'Keep one enabled agent-harness-kit entry with a valid command or URL for this provider.',
      })
    } else if (!matches.length) {
      findings.push({
        path: paths.join(' | '),
        status: 'mcp-not-detected',
        level: 'error',
        remedy:
          'Verify the agent-harness-kit entry manually (TOML table headers only). Run ahk sync if missing.',
      })
    }
  }
  return { provider, ok: !findings.some((item) => item.level === 'error'), findings }
}

export async function runCheck(cwd: string, opts: { json?: boolean }): Promise<void> {
  try {
    const config = await loadConfig(cwd)
    const providers = selectedProviders(config)
    const reports = providers.map((provider) => checkProject(cwd, { ...config, provider }))
    const report = {
      provider: providers.join(', '),
      providers,
      ok: reports.every((r) => r.ok),
      findings: reports.flatMap((r) => r.findings),
    }
    if (opts.json) console.log(JSON.stringify(report))
    else {
      for (const item of report.findings)
        console.log(`${item.level} ${item.path} (${item.status}) — ${item.remedy}`)
      console.log(`AHK check ${report.ok ? 'passed' : 'failed'} for ${report.provider}`)
    }
    if (!report.ok) process.exitCode = 1
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to inspect project'
    if (opts.json) console.log(JSON.stringify({ ok: false, error: message }))
    else console.error(message)
    process.exitCode = 2
  }
}
