import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { safePath } from './maintenance/plans'
import { claudeAgentFiles } from './materializer/claude-code'
import { codexAgentFiles } from './materializer/codex-cli'
import { cursorAgentFiles } from './materializer/cursor'
import { grokAgentFiles } from './materializer/grok'
import { opencodeAgentFiles } from './materializer/opencode'
import { opencodeV2AgentFiles } from './materializer/opencode-v2'
import { buildCapabilityHints } from './materializer/provider-research-capabilities'
import { stampGenerated } from './materializer/scaffold-utils'
import { agentsMd, claudeMd } from './materializer/templates'
import { pkg } from './package-data'

import type { HarnessConfig } from '@/types'

export const stateFile = '.harness/generation-state.json'

interface Baseline {
  generatorVersion: string
  generatedHash: string
  ownership?: 'managed' | 'partial'
}

type Files = Record<string, Baseline>

function regularPath(cwd: string, path: string) {
  const file = safePath(cwd, join(cwd, path))
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return undefined
  if (!stat.isFile()) throw new Error(`Expected a regular file at ${path}`)
  return file
}

function regularFile(cwd: string, path: string) {
  const file = regularPath(cwd, path)
  return file ? readFileSync(file) : undefined
}

function readState(cwd: string): Record<string, Files> {
  const bytes = regularFile(cwd, stateFile)
  if (!bytes) return {}
  const invalid = new Error(
    `Invalid or incompatible ${stateFile}. Restore a trusted backup before generating files.`
  )
  let data
  try {
    data = JSON.parse(bytes.toString())
  } catch {
    throw invalid
  }
  const record = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value)
  if (data?.schemaVersion !== 1 || !record(data.providers)) throw invalid
  for (const files of Object.values(data.providers)) {
    if (!record(files)) throw invalid
    for (const value of Object.values(files)) {
      if (
        !record(value) ||
        typeof value.generatorVersion !== 'string' ||
        typeof value.generatedHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(value.generatedHash)
      )
        throw invalid
    }
  }
  return data.providers
}

function templates(config: HarnessConfig) {
  const factories = {
    'claude-code': claudeAgentFiles,
    'codex-cli': codexAgentFiles,
    cursor: cursorAgentFiles,
    'grok-cli': grokAgentFiles,
    opencode: opencodeAgentFiles,
    'opencode-v2': opencodeV2AgentFiles,
  }
  const hints = ['codex-cli', 'grok-cli'].includes(config.provider)
    ? ''
    : buildCapabilityHints(config.provider)
  const entries = factories[config.provider](config, hints)
  if (!config.providers?.length || config.providers[0] === config.provider)
    entries.push({ relPath: 'AGENTS.md', content: stampGenerated(agentsMd(config, hints)) })
  if (config.provider === 'claude-code') {
    entries.push({ relPath: 'CLAUDE.md', content: stampGenerated(claudeMd(config, hints)) })
  }
  return entries
}

const hash = (content: string | Buffer) => createHash('sha256').update(content).digest('hex')

// Only materializer paths are read. An inventory is evidence for diagnostics,
// never authority to write, retire or adopt a customized file.
export function generationPlan(cwd: string, config: HarnessConfig) {
  const files = readState(cwd)[config.provider] ?? {}
  const entries = templates(config)
  for (const entry of entries) regularPath(cwd, entry.relPath)
  const inspect = () =>
    entries.map(({ relPath: path, content }) => {
      const live = regularFile(cwd, path)
      const generatedHash = hash(content)
      const observed = live && hash(live)
      const previous = files[path]?.generatedHash
      let status: string
      if (!live) status = 'missing'
      else if (observed === generatedHash) status = 'current'
      else if (!previous) status = 'unverified'
      else status = observed === previous ? 'outdated' : 'customized'
      return { path, status, generatedHash }
    })

  function base(path: string) {
    const previous = files[path]?.generatedHash
    if (!previous) return undefined
    const bytes = regularFile(cwd, '.harness/generation-bases/' + previous)
    if (bytes && hash(bytes) !== previous) throw new Error('Corrupt generation base for ' + path)
    return bytes
  }

  function record(merged: Set<string> = new Set()) {
    const next: Files = {}
    for (const entry of inspect()) {
      if (entry.status === 'current' || merged.has(entry.path)) {
        const path = '.harness/generation-bases/' + entry.generatedHash
        const bytes = regularFile(cwd, path)
        if (!bytes) {
          mkdirSync(dirname(join(cwd, path)), { recursive: true, mode: 0o700 })
          writeFileSync(
            join(cwd, path),
            entries.find((item) => item.relPath === entry.path)!.content,
            { mode: 0o600, flag: 'wx' }
          )
        } else if (hash(bytes) !== entry.generatedHash)
          throw new Error('Damaged generation base for ' + entry.path)
        next[entry.path] = {
          generatorVersion: pkg.version,
          generatedHash: entry.generatedHash,
          ownership: merged.has(entry.path) ? 'partial' : 'managed',
        }
      } else if (files[entry.path]) {
        next[entry.path] = files[entry.path]
      }
    }
    const providers = readState(cwd)
    providers[config.provider] = next
    const output = JSON.stringify({ schemaVersion: 1, providers }, null, 2) + '\n'
    if (regularFile(cwd, stateFile)?.toString() === output) return
    const path = join(cwd, stateFile)
    mkdirSync(dirname(path), { recursive: true })
    const temporary = path + '.' + randomUUID()
    try {
      writeFileSync(temporary, output, { mode: 0o600, flag: 'wx' })
      renameSync(temporary, path)
    } finally {
      rmSync(temporary, { force: true })
    }
  }

  return { inspect, record, base, entries, files }
}
