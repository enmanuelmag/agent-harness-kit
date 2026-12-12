import { createHash, randomUUID } from 'node:crypto'
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

import { safePath } from './maintenance/plans'

export type Change = { path: string; before: Buffer | null; after: Buffer | null; mode?: number }
type Entry = { path: string; before: string | null; after: string | null; mode: number }
export const digest = (value: Buffer | null) =>
  value === null ? null : createHash('sha256').update(value).digest('hex')
const backupRoot = '.harness/backups'
const idPattern = /^generation-\d+-[a-f0-9-]{36}$/

function target(cwd: string, path: string) {
  if (!path || path.split(/[\\/]/).some((p) => !p || p === '.' || p === '..' || p.includes(':')))
    throw new Error('Invalid generation path')
  const file = safePath(cwd, join(cwd, path))
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (stat && !stat.isFile()) throw new Error(`Not a regular file: ${path}`)
  return { file, stat }
}

function current(cwd: string, path: string) {
  const { file, stat } = target(cwd, path)
  return stat ? readFileSync(file) : null
}

function replace(cwd: string, path: string, bytes: Buffer | null, mode: number) {
  const { file } = target(cwd, path)
  if (!bytes) return rmSync(file, { force: true })
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + '.' + randomUUID()
  try {
    writeFileSync(tmp, bytes, { mode: mode & 0o777, flag: 'wx' })
    renameSync(tmp, file)
  } finally {
    rmSync(tmp, { force: true })
  }
}

function validatePath(path: string) {
  const allowed =
    /^(?:AGENTS\.md|CLAUDE\.md|\.gitignore|health\.(?:sh|bat)|agent-harness-kit\.config\.json|\.mcp\.json|opencode\.jsonc?|\.harness\/(?:skills-state\.json|generation-state\.json|generation-bases\/[a-f0-9]{64})|\.(?:claude|codex|cursor|grok|opencode|agents)\/(?:(?:agents|skills)\/.+|config\.toml|settings(?:\.local)?\.json|mcp\.json|permissions\.json|opencode\.jsonc?))$/
  if (typeof path !== 'string' || !allowed.test(path.replaceAll('\\', '/')))
    throw new Error(`Unexpected generated path: ${path}`)
}

export function applyChanges(
  cwd: string,
  changes: Change[],
  verify?: () => void
): string | undefined {
  if (!changes.length) return undefined
  const seen = new Set<string>()
  const entries: Entry[] = changes.map(({ path, before, after }) => {
    validatePath(path)
    if (seen.has(path) || digest(current(cwd, path)) !== digest(before))
      throw new Error(`Stale plan for ${path}. Preview again.`)
    seen.add(path)
    return {
      path,
      before: digest(before),
      after: digest(after),
      mode: (target(cwd, path).stat?.mode ?? 0o600) & 0o777,
    }
  })
  const id = 'generation-' + Date.now() + '-' + randomUUID()
  const folder = safePath(cwd, join(cwd, backupRoot, id))
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  writeFileSync(join(folder, '.gitignore'), '*\n', { flag: 'wx', mode: 0o600 })
  for (const [i, change] of changes.entries()) {
    if (change.before)
      writeFileSync(join(folder, String(i)), change.before, { flag: 'wx', mode: 0o600 })
  }
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify(entries), { flag: 'wx', mode: 0o600 })
  let written = 0
  try {
    for (const [i, change] of changes.entries()) {
      if (digest(current(cwd, change.path)) !== entries[i].before)
        throw new Error(`Concurrent edit: ${change.path}`)
      replace(cwd, change.path, change.after, change.mode ?? entries[i].mode)
      written++
    }
    for (const entry of entries) {
      if (digest(current(cwd, entry.path)) !== entry.after)
        throw new Error(`Verification failed: ${entry.path}`)
    }
    verify?.()
    writeFileSync(join(folder, 'complete'), '', { flag: 'wx' })
    return id
  } catch (error) {
    const unresolved: string[] = []
    while (written) {
      const i = --written
      const change = changes[i]
      try {
        if (digest(current(cwd, change.path)) !== entries[i].after)
          throw new Error('Concurrent edit')
        replace(cwd, change.path, change.before, entries[i].mode)
      } catch {
        unresolved.push(change.path)
      }
    }
    if (unresolved.length)
      throw new Error(
        `Preserved concurrent edits or failed recovery at ${unresolved.join(', ')}. Inspect ${folder}`,
        { cause: error }
      )
    throw error
  }
}

export function rollbackPlan(cwd: string, requested?: string) {
  const root = safePath(cwd, join(cwd, backupRoot))
  const ids = lstatSync(root, { throwIfNoEntry: false })
    ? readdirSync(root)
        .filter((id) => idPattern.test(id))
        .sort()
        .reverse()
    : []
  const id = ids.find(
    (item) =>
      (!requested || requested === item) &&
      current(cwd, join(backupRoot, item, 'complete')) !== null
  )
  if (!id) throw new Error('No matching completed generation backup. Check .harness/backups.')
  const prefix = join(backupRoot, id)
  const entries: Entry[] = JSON.parse(
    current(cwd, join(prefix, 'manifest.json'))?.toString() ?? 'null'
  )
  if (!Array.isArray(entries) || !entries.length) throw new Error('Invalid generation backup')
  const conflicts: string[] = []
  const changes = entries.map((entry, i) => {
    validatePath(entry.path)
    const before = current(cwd, entry.path)
    if (digest(before) !== entry.after) conflicts.push(entry.path)
    const after = entry.before === null ? null : current(cwd, join(prefix, String(i)))
    if (digest(after) !== entry.before || !Number.isInteger(entry.mode))
      throw new Error(`Damaged backup for ${entry.path}`)
    return { path: entry.path, before, after, mode: entry.mode }
  })
  return { id, conflicts, changes }
}
