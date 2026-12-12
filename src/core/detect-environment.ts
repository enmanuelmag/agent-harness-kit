import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { OPENCODE_CONFIG_PATHS, parseOpenCodeConfig } from './materializer/opencode-v2-config'

import type { Provider } from '@/types'

export interface EnvironmentInventory {
  providers: (Provider | 'opencode-unknown')[]
  agents: string[]
  skills: string[]
  instructions: string[]
  configs: string[]
  servers: { name: string; path: string }[]
  warnings: string[]
}

const targets = [
  { id: 'claude-code', root: '.claude', configs: ['.mcp.json'] },
  { id: 'codex-cli', root: '.codex', configs: ['.codex/config.toml'] },
  { id: 'cursor', root: '.cursor', configs: ['.cursor/mcp.json'] },
  { id: 'grok-cli', root: '.grok', configs: ['.grok/config.toml'] },
  { id: 'opencode', root: '.opencode', configs: OPENCODE_CONFIG_PATHS },
] as const

export function projectMcpPaths(provider: Provider): readonly string[] {
  if (provider === 'opencode-v2') return OPENCODE_CONFIG_PATHS
  if (provider === 'opencode') return ['opencode.json']
  return targets.find((target) => target.id === provider)!.configs
}

// Scan only table names. Never interpret commands or interpolate environment values.
function tomlServerNames(text: string): string[] {
  const names = new Set<string>()
  let multiline = ''
  for (const line of text.split(/\r?\n/)) {
    if (multiline) {
      if (line.includes(multiline)) multiline = ''
      continue
    }
    if (line.trimStart().startsWith('#')) continue
    const start = line.match(/=\s*("""|''')/)
    if (start && !line.slice(start.index! + start[0].length).includes(start[1]))
      multiline = start[1]
    const header = line.match(
      /^\s*\[\s*mcp_servers\s*\.\s*(?:"([^"]+)"|'([^']+)'|([\w-]+))\s*(?:\.|\])/
    )
    if (header) names.add(header[1] ?? header[2] ?? header[3])
  }
  return [...names]
}

function readServerNames(
  file: string,
  path: string,
  id: Provider,
  variants: Set<Provider>,
  warnings: Set<string>
): string[] {
  if (lstatSync(file).size > 2 * 1024 * 1024) throw new Error('Oversized config')
  const text = readFileSync(file, 'utf8')
  if (path.endsWith('.toml')) {
    warnings.add(
      `Check inline or dotted MCP settings in ${path} manually. Only TOML table headers are inventoried.`
    )
    return tomlServerNames(text)
  }
  if (id === 'opencode') {
    const { mcp = {} } = parseOpenCodeConfig(text, path)
    const { servers, ...legacy } = mcp as Record<string, unknown>
    if (
      servers &&
      Object.values(servers).some(
        (value) => typeof value !== 'object' || !value || Array.isArray(value)
      )
    ) {
      throw new Error('Ambiguous servers entry')
    }
    if (servers) variants.add('opencode-v2')
    if (Object.keys(legacy).length) variants.add('opencode')
    return [...Object.keys(legacy), ...Object.keys(servers ?? {})]
  }
  const config = JSON.parse(text)
  const valid = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value)
  if (!valid(config) || ('mcpServers' in config && !valid(config.mcpServers)))
    throw new Error('Invalid MCP schema')
  return Object.keys(config.mcpServers ?? {})
}

/** Project artifacts only. Do not load the executable AHK config or connect to storage. */
export function detectEnvironment(cwd: string): EnvironmentInventory {
  const result: EnvironmentInventory = {
    providers: [],
    agents: [],
    skills: [],
    instructions: [],
    configs: [],
    servers: [],
    warnings: [],
  }
  const warnings = new Set<string>()
  function inspect<T>(path: string, read: (file: string) => T): T | undefined {
    let file = cwd
    try {
      for (const part of path.split('/')) {
        file = join(file, part)
        const stat = lstatSync(file)
        if (stat.isSymbolicLink() || !(stat.isDirectory() || stat.isFile())) {
          warnings.add(`Skipped non-regular path ${path}. Inspect it manually.`)
          return
        }
      }
      return read(file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        warnings.add(`Cannot inspect ${path}. Check file permissions, size and syntax.`)
      }
    }
  }
  const isFile = (path: string) => inspect(path, (file) => lstatSync(file).isFile())
  const entries = (path: string) => inspect(path, (file) => readdirSync(file).sort()) ?? []
  for (const path of ['AGENTS.md', 'CLAUDE.md', 'GROK.md', '.claude/CLAUDE.md', '.cursorrules']) {
    if (isFile(path)) result.instructions.push(path)
  }

  for (const { id, root, configs } of targets) {
    const present = configs.filter(isFile)
    const directory = entries(root).some((name) => {
      const path = root + '/' + name
      if (name === 'agents' || name === 'skills' || name === 'rules')
        return entries(path).length > 0
      return (
        ['settings.json', 'settings.local.json', 'permissions.json', 'CLAUDE.md'].includes(name) &&
        isFile(path)
      )
    })
    const guide =
      (id === 'claude-code' && result.instructions.includes('CLAUDE.md')) ||
      (id === 'cursor' && result.instructions.includes('.cursorrules')) ||
      (id === 'grok-cli' && result.instructions.includes('GROK.md'))
    if (directory || guide || present.length) {
      const variants = new Set<Provider>()
      for (const path of present) {
        result.configs.push(path)
        const names = inspect(path, (file) => readServerNames(file, path, id, variants, warnings))
        for (const name of names?.sort() ?? []) {
          if (!/^[a-zA-Z0-9_.-]+$/.test(name)) {
            warnings.add(`Inspect non-standard MCP server identifiers in ${path} manually.`)
            continue
          }
          result.servers.push({ name, path })
        }
      }
      if (id !== 'opencode') result.providers.push(id)
      else if (variants.size === 1 && present.length === 1) result.providers.push(...variants)
      else {
        result.providers.push('opencode-unknown')
        warnings.add(
          'Confirm OpenCode v1 or v2 manually. Check shared .opencode paths and consolidate conflicting MCP entries.'
        )
      }
    }

    const agentRoot = `${root}/agents`
    for (const file of entries(agentRoot)) {
      const path = `${agentRoot}/${file}`
      if (file.endsWith(id === 'codex-cli' ? '.toml' : '.md') && isFile(path)) {
        result.agents.push(path)
        if (/^(lead|builder)\./.test(file))
          warnings.add(`Review possible legacy role ${path} before migrating to Engineer.`)
      }
    }
    const skillRoot = id === 'codex-cli' ? '.agents/skills' : `${root}/skills`
    for (const dir of entries(skillRoot)) {
      const path = `${skillRoot}/${dir}/SKILL.md`
      if (isFile(path)) result.skills.push(path)
    }
  }
  const skillNames = new Set<string>()
  for (const path of result.skills) {
    const name = path.split('/').at(-2)!
    if (skillNames.has(name) && !name.startsWith('ahk-')) {
      warnings.add(`Compare copies of skill ${name} before choosing a shared source.`)
    }
    skillNames.add(name)
  }
  const seen = new Set<string>()
  for (const { name } of result.servers) {
    if (seen.has(name))
      warnings.add(`Compare MCP definitions for ${name} across the listed files before merging.`)
    seen.add(name)
  }
  result.warnings = [...warnings]
  return result
}
