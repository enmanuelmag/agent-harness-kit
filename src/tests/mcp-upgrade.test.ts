import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'

import { MaintenanceService } from '@/core/maintenance/operations'
import { upgradeWorkspace } from '@/core/maintenance/upgrade'
import { createMcpServer } from '@/core/mcp-server'
import { pkg } from '@/core/package-data'
import { __configureUpdateCheckForTests, __resetUpdateCacheForTests } from '@/core/update-check'

const latest = '999.0.0'
function fixture(t: TestContext, version = latest) {
  const cwd = mkdtempSync(join(tmpdir(), 'ahk-auto-test-'))
  const root = join(cwd, 'node_modules', pkg.name)
  const metadata = (version: string) =>
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: pkg.name, version }))
  __configureUpdateCheckForTests({ fetch: async () => Response.json({ version }) })
  t.after(() => {
    __resetUpdateCacheForTests()
    if (version !== pkg.version) rmSync(cwd, { recursive: true, force: true })
  })
  return { cwd, root, metadata }
}

test('MCP offers a single upgrade, preserves explicit plans and limits rollback to the CLI', async (t) => {
  const { cwd } = fixture(t, pkg.version)
  const client = new Client({ name: 'upgrade-test', version: '1' })
  const server = createMcpServer(undefined, cwd, undefined, undefined, {
    homeDir: join(cwd, 'home'),
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(b)
  await client.connect(a)
  t.after(async () => {
    await client.close()
    await server.close()
    rmSync(cwd, { recursive: true, force: true })
  })
  const tools = (await client.listTools()).tools.map((x) => x.name)
  assert.deepEqual(tools.filter((n) => n.startsWith('ahk.upgrade')).sort(), [
    'ahk.upgrade',
    'ahk.upgrade.apply',
    'ahk.upgrade.plan',
  ])
  assert.ok(!tools.some((n) => n.startsWith('ahk.rollback')))
  const upgrade = (args = {}) => client.callTool({ name: 'ahk.upgrade', arguments: args })
  const code = (result: Awaited<ReturnType<typeof upgrade>>) =>
    (result.structuredContent as { code: string }).code
  assert.equal(code(await upgrade()), 'not_initialized')
  const result = await client.callTool({
    name: 'ahk.init',
    arguments: {
      name: 'Example',
      description: 'Example',
      provider: 'codex-cli',
      storageScope: 'local',
    },
  })
  assert.equal(result.isError, false)
  const watch = (command: string) =>
    client.callTool({ name: 'ahk.watch.' + command, arguments: {} })
  assert.equal((await watch('start')).isError, false)
  assert.equal(code(await upgrade()), 'watch_active')
  assert.equal((await watch('stop')).isError, false)
  const guide = join(cwd, 'AGENTS.md')
  rmSync(guide)
  assert.equal((await upgrade({ dryRun: true })).isError, true)
  assert.equal(existsSync(guide), false)
  const applied = await upgrade()
  assert.equal(applied.isError, false, JSON.stringify(applied.content))
  assert.equal(code(applied), 'upgraded')
  assert.match(readFileSync(guide, 'utf8'), /ahk\.upgrade/)
  assert.equal(code(await upgrade()), 'unchanged')
  const cli = new MaintenanceService(cwd)
  try {
    const plan = await cli.execute('rollback.plan')
    assert.ok(plan.ok)
    assert.ok((await cli.execute('rollback.apply', { planId: plan.data!.planId })).ok)
    assert.equal(existsSync(guide), false)
  } finally {
    await cli.dispose()
  }
})

for (const kind of [
  'local',
  'global',
  'conflict',
  'failed',
  'mismatch',
  'partial',
  'missing',
] as const) {
  test('npm upgrade and fresh CLI migration: ' + kind, async (t) => {
    const { cwd, root, metadata } = fixture(t)
    writeFileSync(join(cwd, 'agent-harness-kit.config.json'), '{}')
    const active = kind === 'global' ? join(cwd, 'prefix/lib/node_modules', pkg.name) : root
    mkdirSync(active, { recursive: true })
    if (kind === 'global')
      writeFileSync(
        join(active, 'package.json'),
        JSON.stringify({ name: pkg.name, version: pkg.version })
      )
    else {
      metadata(pkg.version)
      writeFileSync(
        join(cwd, 'package.json'),
        JSON.stringify({ devDependencies: { [pkg.name]: pkg.version } })
      )
    }
    let installed = false,
      migrated = false
    const result = await upgradeWorkspace(
      cwd,
      async (command, args, dir) => {
        assert.equal(command, process.execPath)
        if (args[1] === 'root') return { status: 0, stdout: join(cwd, 'prefix/lib/node_modules') }
        if (args[1] === 'install') {
          assert.ok(args.includes(pkg.name + '@' + latest))
          assert.equal(args.includes('--global'), kind === 'global')
          assert.equal(args.includes('--save-dev'), kind !== 'global')
          assert.equal(dir === cwd, kind !== 'global')
          if (kind === 'failed') return { status: 1, stdout: 'secret' }
          installed = true
          if (kind !== 'mismatch')
            writeFileSync(
              join(active, 'package.json'),
              JSON.stringify({ name: pkg.name, version: latest })
            )
          if (kind === 'missing') rmSync(join(active, 'package.json'))
          if (kind === 'partial' || kind === 'missing') return { status: 1, stdout: 'secret' }
          return { status: 0, stdout: '' }
        }
        assert.ok(installed)
        assert.deepEqual(args, [join(active, 'bin/ahk.js'), 'upgrade', '--yes', '--json'])
        assert.equal(dir, cwd)
        migrated = true
        return {
          status: kind === 'conflict' ? 1 : 0,
          stdout: JSON.stringify({
            target: latest,
            conflicts: kind === 'conflict' ? ['AGENTS.md'] : [],
            files: [],
            providers: ['codex-cli'],
            notices: [],
            preserved: [],
          }),
        }
      },
      active
    )
    assert.equal(migrated, ['local', 'global', 'conflict'].includes(kind))
    if (kind === 'partial' || kind === 'missing') {
      assert.equal(result.code, 'project_upgrade_failed')
      assert.equal(result.data?.installed, kind === 'partial' ? latest : null)
      assert.equal(result.data?.restartRequired, true)
      assert.doesNotMatch(JSON.stringify(result), /secret/)
      return
    }
    assert.equal(
      result.code,
      kind === 'conflict'
        ? 'conflict'
        : kind === 'failed'
          ? 'upgrade_failed'
          : kind === 'mismatch'
            ? 'version_mismatch'
            : 'upgraded'
    )
    assert.equal(result.data?.restartRequired, installed)
    assert.doesNotMatch(JSON.stringify(result), /secret/)
    assert.equal(existsSync(join(cwd, '.harness/maintenance.lock')), false)
  })
}
