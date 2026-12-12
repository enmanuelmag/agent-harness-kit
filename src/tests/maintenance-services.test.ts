import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { applyConfigDefaults } from '../commands/init-helpers'
import { openDB } from '../core/db'
import { SQLiteDriver } from '../core/drivers/sqlite'
import { MaintenanceService } from '../core/maintenance/operations'
import { PlanStore, withMaintenanceLock } from '../core/maintenance/plans'
import { inputContracts } from '../core/mcp-contracts'
import { assertNormalized } from '../core/mcp-normalizers'
import { openSQLite } from '../core/sqlite-adapter'

import type { Provider } from '../types'

function fixture(provider: Provider = 'opencode') {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ahk-maintenance-')))
  const homeDir = join(cwd, 'fake-home'); mkdirSync(homeDir)
  const config = applyConfigDefaults({ name: 'Fixture', description: 'Isolated fixture', provider, docsPath: './docs', scope: 'local' })
  writeFileSync(join(cwd, 'agent-harness-kit.config.json'), JSON.stringify(config))
  const service = new MaintenanceService(cwd, { homeDir })
  return { cwd, homeDir, config, service, async cleanup() { await service.dispose(); rmSync(cwd, { recursive: true, force: true }) } }
}
function bytes(root: string, prefix = ''): Record<string, string> {
  return Object.fromEntries(readdirSync(join(root, prefix), { withFileTypes: true }).flatMap(entry => {
    const path = join(prefix, entry.name)
    return entry.isDirectory() ? Object.entries(bytes(root, path)) : [[path, readFileSync(join(root, path)).toString('base64')]]
  }))
}

test('retired model operations fail without writing', async () => {
  const f = fixture('codex-cli')
  try {
    const before = bytes(f.cwd)
    assert.equal((await f.service.execute('models')).code, 'unsupported_operation')
    assert.equal((await f.service.execute('models.apply_defaults')).code, 'unsupported_operation')
    assert.deepEqual(bytes(f.cwd), before)
  } finally { await f.cleanup() }
})

test('ambiguous populated storage candidates request the actual supported source field without writes', async () => {
  const f = fixture()
  try {
    for (const scope of ['local', 'global'] as const) {
      const db = await openDB({ ...f.config, storage: { ...f.config.storage, scope } }, f.cwd, f.homeDir)
      try { await db.addTask({ slug: `${scope}-data`, title: `${scope} source data` }) } finally { await db.close() }
    }
    const before = bytes(f.cwd)
    const plan = await f.service.execute('migrate.storage.plan')
    assert.equal(plan.ok, true, plan.message)
    const result = await f.service.execute('migrate.storage.apply', { planId: plan.data!.planId })
    assert.equal(result.code, 'needs_input')
    assert.deepEqual(result.required, ['source'])
    assert.match(result.message!, /fresh storage plan.*candidate path/)
    assert.deepEqual(bytes(f.cwd), before)
    const candidates = plan.data!.candidates as { path: string }[]
    const recovered = inputContracts['ahk.migrate.storage.plan'].parse({ source: candidates[0].path })
    assertNormalized(recovered)
    assert.equal(recovered.source, candidates[0].path)
  } finally { await f.cleanup() }
})

test('provider migration refuses to overwrite destination edits made after preview', async () => {
  const f = fixture()
  try {
    const dir = join(f.cwd, '.codex', 'agents')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'default.toml')
    writeFileSync(file, 'original')
    const plan = await f.service.execute('migrate.provider.plan', { to: 'codex-cli', force: true })
    assert.equal(plan.ok, true, plan.message)
    writeFileSync(file, 'user edits')
    const before = bytes(f.cwd)
    const result = await f.service.execute('migrate.provider.apply', { planId: plan.data!.planId })
    assert.equal(result.code, 'stale_plan')
    assert.deepEqual(bytes(f.cwd), before)
  } finally { await f.cleanup() }
})

test('plans are byte-read-only, server-owned, expire and cap retained entries', async () => {
  const f = fixture()
  try {
    const before = bytes(f.cwd)
    for (const operation of ['sync.plan', 'migrate.storage.plan', 'migrate.specs.plan', 'reset.plan']) {
      const result = await f.service.execute(operation, operation === 'reset.plan' ? { db: true } : {})
      assert.equal(result.ok, true, result.message)
    }
    assert.deepEqual(bytes(f.cwd), before)
    assert.equal((await f.service.execute('sync.apply', { planId: 'forged' })).code, 'invalid_plan')
    let now = 0; const store = new PlanStore(() => now)
    const first = store.create('sync', {}, 'rev', {}).id
    for (let n = 0; n < 32; n++) store.create('sync', {}, 'rev', {})
    assert.equal(store.get(first), undefined)
    const last = store.create('sync', {}, 'rev', {}).id
    now = 600_001; assert.equal(store.get(last), undefined)
  } finally { await f.cleanup() }
})

test('stale plans and concurrent cross-process apply locks make no generated changes', async () => {
  const f = fixture()
  try {
    const plan = await f.service.execute('sync.plan')
    writeFileSync(join(f.cwd, 'AGENTS.md'), 'developer customization')
    const stale = await f.service.execute('sync.apply', { planId: plan.data!.planId })
    assert.equal(stale.code, 'stale_plan')
    assert.equal(readFileSync(join(f.cwd, 'AGENTS.md'), 'utf8'), 'developer customization')
    await withMaintenanceLock(f.cwd, async () => {
      const outcome = await f.service.execute('build')
      assert.equal(outcome.code, 'maintenance_busy')
      const child = spawn(process.execPath, ['--import', 'tsx/esm', '--input-type=module', '-e', `import { withMaintenanceLock } from ${JSON.stringify(join(process.cwd(), 'src/core/maintenance/plans.ts'))}; try { await withMaintenanceLock(${JSON.stringify(f.cwd)}, async()=>{});process.exitCode=3 } catch(e) { if(!String(e).includes('maintenance_busy'))process.exitCode=4 }`])
      const code = await new Promise<number | null>((resolveCode, reject) => { child.once('error', reject); child.once('close', resolveCode) })
      assert.equal(code, 0)
    })
    assert.equal(existsSync(join(f.cwd, '.harness', 'maintenance.lock')), false)
  } finally { await f.cleanup() }
})

test('failed backup preserves every target', async () => {
  const f = fixture('claude-code')
  try {
    writeFileSync(join(f.cwd, 'AGENTS.md'), 'custom')
    mkdirSync(join(f.cwd, '.harness'), { recursive: true }); writeFileSync(join(f.cwd, '.harness', 'backups'), 'cannot create directory')
    const result = await f.service.execute('build', { force: true })
    assert.equal(result.ok, false)
    assert.equal(readFileSync(join(f.cwd, 'AGENTS.md'), 'utf8'), 'custom')
    assert.equal(existsSync(join(f.cwd, 'agent-harness-kit.config.local.json')), false)
  } finally { await f.cleanup() }
})

test('storage plan/apply persists requested scope, verifies destination and fences owned handles', async () => {
  const f = fixture()
  let closed = 0; let reopened = 0
  const service = new MaintenanceService(f.cwd, { homeDir: f.homeDir, beforeStorageChange: async () => { closed++ }, afterStorageChange: async () => { reopened++ } })
  try {
    const db = await openDB(f.config, f.cwd, f.homeDir)
    await db.addTask({ slug: 'keep', title: 'Preserved' }); await db.writeStorageState(f.cwd); await db.close()
    const before = bytes(f.cwd)
    const plan = await service.execute('migrate.storage.plan', { scope: 'global' })
    assert.equal(plan.ok, true, plan.message); assert.deepEqual(bytes(f.cwd), before)
    const result = await service.execute('migrate.storage.apply', { planId: plan.data!.planId })
    assert.equal(result.ok, true, result.message)
    assert.equal(closed, 1); assert.equal(reopened, 1)
    assert.equal(existsSync(join(f.cwd, '.harness', 'harness.db')), true, 'source inode is retained for native recovery')
    assert.equal(existsSync(String(result.data!.destination)), true)
    assert.equal(JSON.parse(readFileSync(join(f.cwd, 'agent-harness-kit.config.local.json'), 'utf8')).storage.scope, 'global')
    assert.equal((result.data!.counts as { tasks: number }).tasks, 1)
  } finally { await service.dispose(); await f.cleanup() }
})

test('reset requires explicit confirmation, complete backups, and selected role names', async () => {
  const f = fixture()
  try {
    mkdirSync(join(f.cwd, '.opencode', 'agents'), { recursive: true })
    writeFileSync(join(f.cwd, '.opencode', 'agents', 'engineer.md'), 'mine')
    writeFileSync(join(f.cwd, '.opencode', 'agents', 'custom.md'), 'custom')
    const plan = await f.service.execute('reset.plan', { targets: ['engineer'] })
    assert.equal((await f.service.execute('reset.apply', { planId: plan.data!.planId })).code, 'needs_input')
    assert.equal(readFileSync(join(f.cwd, '.opencode', 'agents', 'engineer.md'), 'utf8'), 'mine')
    const next = await f.service.execute('reset.plan', { targets: ['engineer'] })
    const done = await f.service.execute('reset.apply', { planId: next.data!.planId, confirm: true })
    assert.equal(done.ok, true, done.message)
    assert.equal(existsSync(join(f.cwd, '.opencode', 'agents', 'engineer.md')), false)
    assert.equal(readFileSync(join(f.cwd, '.opencode', 'agents', 'custom.md'), 'utf8'), 'custom')
    assert.equal(readFileSync(join(String(done.data!.backupDir), '.opencode', 'agents', 'engineer.md'), 'utf8'), 'mine')
  } finally { await f.cleanup() }
})

test('init requires no native model choices and initializes once', async () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ahk-maintenance-init-')))
  const service = new MaintenanceService(cwd, { homeDir: join(cwd, 'home') })
  try {
    const args = { name: 'Project', description: 'Fixture', provider: 'claude-code', storageScope: 'local', notifications: false }
    const result = await service.execute('init', args)
    assert.equal(result.ok, true, result.message)
    assert.equal(existsSync(join(cwd, '.claude', 'agents', 'engineer.md')), true)
    assert.equal((await service.execute('init', args)).code, 'already_initialized')
  } finally { await service.dispose(); rmSync(cwd, { recursive: true, force: true }) }
})

test('managed watch starts once, stops and disposal rejects further operations; paths cannot escape', async () => {
  const f = fixture()
  try {
    const started = await f.service.execute('watch.start')
    assert.equal(started.ok, true)
    assert.equal((await f.service.execute('watch.start')).data?.alreadyRunning, true)
    assert.equal((await f.service.execute('watch.stop')).ok, true)
    assert.equal((await f.service.execute('export', { format: 'sql' })).code, 'unsupported_format')
    assert.equal((await f.service.execute('export', { format: 'json', output: '../unsafe.json' })).ok, false)
    symlinkSync(join(f.cwd, 'fake-home'), join(f.cwd, '.opencode'))
    assert.equal((await f.service.execute('sync.plan')).ok, false)
    await f.service.dispose()
    assert.equal((await f.service.execute('status')).code, 'disposed')
  } finally { await f.cleanup() }
})


test('status SQL pagination counts archived tasks without loading all task/action history', async () => {
  const f = fixture()
  try {
    const db = await openDB(f.config, f.cwd, f.homeDir)
    for (let n = 0; n < 30; n++) { const task = await db.addTask({ slug: `task-${n}`, title: `Task ${n}` }); if (n < 3) await db.tasks.archive(task.id) }
    await db.close()
    const first = await f.service.execute('status', { limit: 5 })
    assert.equal(first.ok, true, first.message)
    assert.equal((first.data!.tasks as unknown[]).length, 5)
    assert.equal(first.data!.total, 27); assert.equal(first.data!.archivedCount, 3); assert.equal(first.data!.nextOffset, 5)
    const archived = await f.service.execute('status', { archived: true, limit: 5 })
    assert.equal((archived.data!.tasks as unknown[]).length, 3); assert.equal(archived.data!.total, 3); assert.equal(archived.data!.nextOffset, null)
  } finally { await f.cleanup() }
})


test('storage maintenance refuses another live AHK owner without losing writes or changing configuration', async () => {
  const f = fixture()
  try {
    const live = await openDB(f.config, f.cwd, f.homeDir)
    await live.addTask({ slug: 'original', title: 'Original' }); await live.writeStorageState(f.cwd)
    const plan = await f.service.execute('migrate.storage.plan', { scope: 'global' })
    assert.equal(plan.ok, true, plan.message)
    const result = await f.service.execute('migrate.storage.apply', { planId: plan.data!.planId })
    assert.equal(result.code, 'database_busy', result.message)
    assert.equal(existsSync(join(f.cwd, 'agent-harness-kit.config.local.json')), false)
    await live.addTask({ slug: 'still-live', title: 'Still live' })
    assert.equal((await live.getTasks()).length, 2)
    await live.close()
  } finally { await f.cleanup() }
})

test('real SQLite write barrier blocks an independent process late commit; retained source and old-config fence preserve recovery', async () => {
  const f = fixture()
  try {
    const db = await openDB(f.config, f.cwd, f.homeDir)
    await db.addTask({ slug: 'before', title: 'Before' }); await db.writeStorageState(f.cwd); await db.close()
    const source = join(f.cwd, '.harness', 'harness.db')
    const script = `import { openSQLite } from ${JSON.stringify(join(process.cwd(), 'src/core/sqlite-adapter.ts'))}; const db=openSQLite(${JSON.stringify(source)}); db.exec('PRAGMA busy_timeout=0'); try {db.exec("INSERT INTO tasks(slug,title,created_at,updated_at) VALUES ('late','Late','now','now')"); process.stdout.write('committed')} catch(e) {if(!String(e).includes('database is locked'))throw e;process.stdout.write('blocked')} finally {db.close()}`
    let attempted = false
    const internal = f.service as unknown as { backupJson: (data: unknown, label: string) => string }
    const backup = internal.backupJson.bind(f.service)
    internal.backupJson = (data, label) => {
      if (label === 'source-snapshot') {
        const child = spawnSync(process.execPath, ['--import', 'tsx/esm', '--input-type=module', '-e', script], { encoding: 'utf8' })
        assert.equal(child.status, 0, child.stderr); assert.equal(child.stdout, 'blocked')
        attempted = true
      }
      return backup(data, label)
    }
    const plan = await f.service.execute('migrate.storage.plan', { scope: 'global' })
    const result = await f.service.execute('migrate.storage.apply', { planId: plan.data!.planId })
    assert.equal(result.ok, true, result.message); assert.equal(attempted, true)
    assert.equal(result.data!.sourceRetained, true); assert.equal(existsSync(source), true)
    const child = spawnSync(process.execPath, ['--import', 'tsx/esm', '--input-type=module', '-e', script], { encoding: 'utf8' })
    assert.equal(child.status, 0, child.stderr); assert.equal(child.stdout, 'committed')
    const native = openSQLite(source, true)
    try { assert.equal(native.prepare('SELECT COUNT(*) n FROM tasks').get()?.n, 2) } finally { native.close() }
    assert.throws(() => new SQLiteDriver(source), /restart_required/)
    const target = openSQLite(String(result.data!.destination), true)
    try { assert.equal(target.prepare('SELECT COUNT(*) n FROM tasks').get()?.n, 1) } finally { target.close() }
  } finally { await f.cleanup() }
})

test('reset uses a consistent backup and DELETE transaction without unlinking a raw live connection', async () => {
  const f = fixture()
  try {
    const db = await openDB(f.config, f.cwd, f.homeDir)
    await db.addTask({ slug: 'original', title: 'Original' }); await db.writeStorageState(f.cwd); await db.close()
    const path = join(f.cwd, '.harness', 'harness.db')
    const native = openSQLite(path)
    try {
      native.exec('BEGIN IMMEDIATE')
      const blockedPlan = await f.service.execute('reset.plan', { db: true, force: true })
      const blocked = await f.service.execute('reset.apply', { planId: blockedPlan.data!.planId })
      assert.equal(blocked.code, 'database_busy', blocked.message)
      assert.equal(native.prepare('SELECT COUNT(*) n FROM tasks').get()?.n, 1)
      native.exec('ROLLBACK')
      const plan = await f.service.execute('reset.plan', { db: true, force: true })
      const result = await f.service.execute('reset.apply', { planId: plan.data!.planId })
      assert.equal(result.ok, true, result.message)
      assert.deepEqual(result.data!.removed, [])
      assert.equal(result.data!.databaseCleared, true); assert.equal(existsSync(path), true)
      const backup = JSON.parse(readFileSync(String(result.data!.databaseBackup), 'utf8'))
      assert.equal(backup.tasks.length, 1)
      assert.equal(native.prepare('SELECT COUNT(*) n FROM tasks').get()?.n, 0)
      native.exec("INSERT INTO tasks(slug,title,created_at,updated_at) VALUES ('after','After','now','now')")
      assert.equal(native.prepare('SELECT COUNT(*) n FROM tasks').get()?.n, 1)
    } finally { native.close() }
  } finally { await f.cleanup() }
})

test('retained retired destination can be intentionally migrated back and reactivated', async () => {
  const f = fixture()
  try {
    const db = await openDB(f.config, f.cwd, f.homeDir)
    await db.addTask({ slug: 'kept', title: 'Kept' }); await db.writeStorageState(f.cwd); await db.close()
    const forward = await f.service.execute('migrate.storage.plan', { scope: 'global' })
    assert.equal((await f.service.execute('migrate.storage.apply', { planId: forward.data!.planId })).ok, true)
    const back = await f.service.execute('migrate.storage.plan', { scope: 'local', force: true })
    const result = await f.service.execute('migrate.storage.apply', { planId: back.data!.planId })
    assert.equal(result.ok, true, result.message)
    const reopened = await openDB(f.config, f.cwd, f.homeDir)
    try { assert.equal((await reopened.getTasks()).length, 1) } finally { await reopened.close() }
  } finally { await f.cleanup() }
})

test('SQLite ownership admission keeps the 64-owner cap atomic across concurrent child processes', async () => {
  const f = fixture()
  try {
    const db = await openDB(f.config, f.cwd, f.homeDir); await db.close()
    const path = join(f.cwd, '.harness', 'harness.db')
    const root = join(f.cwd, '.harness', '.harness.db.ahk-owners')
    for (let n = 0; n < 63; n++) writeFileSync(join(root, `fixture-${n}.owner`), JSON.stringify({ pid: process.pid, id: `fixture-${n}`, generation: 0 }))
    const script = `import { SQLiteDriver } from ${JSON.stringify(join(process.cwd(), 'src/core/drivers/sqlite.ts'))};process.stdout.write('ready\\n'); await new Promise(r=>process.stdin.once('data',r)); try {const d=new SQLiteDriver(${JSON.stringify(path)});process.stdout.write('opened\\n');await new Promise(r=>setTimeout(r,500));await d.close()}catch(e){if(!/database_busy|database is locked/.test(String(e)))throw e;process.stdout.write('busy\\n')}process.stdin.destroy()`
    const start = () => {
      const child = spawn(process.execPath, ['--import', 'tsx/esm', '--input-type=module', '-e', script], { stdio: ['pipe', 'pipe', 'pipe'] })
      let output = '', error = ''
      const ready = new Promise<void>(resolveReady => child.stdout.on('data', chunk => { output += chunk.toString(); if (output.includes('ready')) resolveReady() }))
      child.stderr.on('data', chunk => { error += chunk.toString() })
      const done = new Promise<void>((resolveDone, reject) => { child.once('error', reject); child.once('close', code => { if (code !== 0) reject(new Error(error)); else resolveDone() }) })
      return { child, ready, done, output: () => output }
    }
    const first = start(), second = start()
    await Promise.all([first.ready, second.ready]); first.child.stdin.write('go'); second.child.stdin.write('go')
    await Promise.all([first.done, second.done])
    assert.equal([first.output(), second.output()].filter(text => text.includes('opened')).length, 1)
    assert.equal([first.output(), second.output()].filter(text => text.includes('busy')).length, 1)
    assert.equal(readdirSync(root).filter(name => name.endsWith('.owner')).length, 63)
  } finally { await f.cleanup() }
})

test('SQLite exclusive write failure cleans the created lock; proven-dead owner recovers but malformed owner stays blocked', async () => {
  const f = fixture()
  try {
    const db = await openDB(f.config, f.cwd, f.homeDir); await db.close()
    const path = join(f.cwd, '.harness', 'harness.db')
    const root = join(f.cwd, '.harness', '.harness.db.ahk-owners')
    const lock = join(root, 'exclusive.lock')
    const script = `import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module'; import {withSQLiteMaintenance} from ${JSON.stringify(join(process.cwd(), 'src/core/sqlite-ownership.ts'))};const original=fs.writeFileSync;fs.writeFileSync=(path,...args)=>{if(typeof path==='number')throw Error('injected-write-failure');return original(path,...args)};syncBuiltinESMExports();try{await withSQLiteMaintenance([${JSON.stringify(path)}],async()=>{})}catch(e){if(!String(e).includes('injected-write-failure'))throw e}process.stdout.write(String(fs.existsSync(${JSON.stringify(lock)})))`
    const failed = spawnSync(process.execPath, ['--import', 'tsx/esm', '--input-type=module', '-e', script], { encoding: 'utf8' })
    assert.equal(failed.status, 0, failed.stderr); assert.equal(failed.stdout, 'false')
    const dead = spawnSync(process.execPath, ['-e', 'process.exit(0)'])
    writeFileSync(lock, JSON.stringify({ id: 'dead', pid: dead.pid }))
    const { withSQLiteMaintenance } = await import('../core/sqlite-ownership')
    await withSQLiteMaintenance([path], async () => {})
    assert.equal(existsSync(lock), false)
    writeFileSync(lock, '{partial')
    await assert.rejects(() => withSQLiteMaintenance([path], async () => {}), /database_busy/)
    assert.equal(readFileSync(lock, 'utf8'), '{partial')
  } finally { await f.cleanup() }
})

test('sync preview reports legacy role files before replacement for every provider', async () => {
  for (const provider of ['claude-code', 'codex-cli', 'cursor', 'opencode', 'opencode-v2', 'grok-cli'] as const) {
    const f = fixture(provider)
    try {
      const root = ({ 'claude-code': '.claude', 'codex-cli': '.codex', cursor: '.cursor', opencode: '.opencode', 'opencode-v2': '.opencode', 'grok-cli': '.grok' })[provider]
      const extension = provider === 'codex-cli' ? 'toml' : 'md'
      const legacy = join(root, 'agents', `builder.${extension}`)
      mkdirSync(join(f.cwd, root, 'agents'), { recursive: true })
      writeFileSync(join(f.cwd, legacy), 'custom legacy content')
      const before = bytes(f.cwd)
      const preview = await f.service.execute('sync.plan', { force: true })
      assert.equal(preview.ok, true, provider)
      assert.deepEqual(preview.data?.legacyRoleFiles, [legacy])
      assert.deepEqual(preview.data?.retired, [legacy])
      assert.deepEqual(bytes(f.cwd), before)
    } finally { await f.cleanup() }
  }
})

test('initialization detects legacy agent conflicts before creating project state', async () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ahk-legacy-init-')))
  const service = new MaintenanceService(cwd, { homeDir: join(cwd, 'home') })
  try {
    mkdirSync(join(cwd, '.claude', 'agents'), { recursive: true })
    const legacy = join(cwd, '.claude', 'agents', 'builder.md')
    writeFileSync(legacy, 'custom builder')
    const before = bytes(cwd)
    const result = await service.execute('init', { name: 'Project', description: 'Fixture', provider: 'claude-code', storageScope: 'local' })
    assert.equal(result.ok, false)
    assert.match(result.message!, /Legacy AHK agent files/)
    assert.deepEqual(bytes(cwd), before)
  } finally { await service.dispose(); rmSync(cwd, { recursive: true, force: true }) }
})
