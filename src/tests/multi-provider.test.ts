import assert from 'node:assert/strict'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { loadConfig, selectedProviders } from '@/core/config'
import { HarnessDB, openDB, resolveSqlitePath } from '@/core/db'
import { SQLiteDriver } from '@/core/drivers/sqlite'
import { generationPlan } from '@/core/generation-state'
import { MaintenanceService } from '@/core/maintenance/operations'
import { buildProviders } from '@/core/multi-provider'

import type { Provider } from '@/types'

function fixture(t: TestContext, providers: Provider[] = ['codex-cli', 'claude-code']) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ahk-multi-')))
  const path = (...parts: string[]) => join(cwd, ...parts)
  const file = path('agent-harness-kit.config.json')
  writeFileSync(
    file,
    JSON.stringify({ project: { name: 'Test', description: 'Sample' }, providers })
  )
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  return { cwd, path, file }
}

test('multi-provider configuration validates ordered targets and retains legacy projects', async (t) => {
  const { cwd, file } = fixture(t)
  assert.equal((await loadConfig(cwd)).provider, 'codex-cli')
  for (const providers of [
    null,
    [],
    ['unknown'],
    ['cursor', 'cursor'],
    ['opencode', 'opencode-v2'],
  ]) {
    writeFileSync(file, JSON.stringify({ providers }))
    await assert.rejects(loadConfig(cwd), /providers|opencode/)
  }
  writeFileSync(file, JSON.stringify({ provider: 'cursor', providers: ['codex-cli', 'cursor'] }))
  await assert.rejects(loadConfig(cwd), /first entry/)
  writeFileSync(file, JSON.stringify({ provider: 'cursor' }))
  assert.deepEqual(selectedProviders(await loadConfig(cwd)), ['cursor'])
})

test('one sync writes distinct native resources, preserves edits and is idempotent', async (t) => {
  const { cwd, path } = fixture(t)
  const config = await loadConfig(cwd)
  const service = new MaintenanceService(cwd)
  t.after(() => service.dispose())
  const run = async () => {
    const plan = await service.execute('sync.plan')
    assert.equal(plan.ok, true, plan.message)
    const result = await service.execute('sync.apply', { planId: plan.data!.planId })
    assert.equal(result.ok, true, result.message)
  }
  await run()
  for (const file of [
    'AGENTS.md',
    'CLAUDE.md',
    '.mcp.json',
    '.codex/config.toml',
    '.agents/skills/ahk-review/SKILL.md',
    '.claude/skills/ahk-review/SKILL.md',
  ]) {
    assert.ok(existsSync(path(file)), file)
  }
  for (const provider of selectedProviders(config)) {
    const plan = generationPlan(cwd, { ...config, provider })
    assert.ok(plan.inspect().every((entry) => entry.status === 'current'))
  }
  const backups = () => readdirSync(path('.harness/backups'))
  const first = backups()
  const custom = path('.claude/agents/reviewer.md')
  appendFileSync(custom, '\n# My review\n')
  await run()
  assert.deepEqual(backups(), first)
  assert.match(readFileSync(custom, 'utf8'), /My review/)
  await buildProviders({ ...config, providers: ['codex-cli', 'cursor'] }, cwd, false)
  assert.match(readFileSync(custom, 'utf8'), /My review/)
  assert.ok(existsSync(path('.cursor/agents/reviewer.md')))
})

test('late provider failures cannot partially update already rendered destinations', async (t) => {
  const { cwd, path } = fixture(t)
  const config = await loadConfig(cwd)
  mkdirSync(path('.claude/agents'), { recursive: true })
  writeFileSync(path('.claude/agents/lead.md'), 'custom role')
  writeFileSync(path('AGENTS.md'), 'personal')
  await assert.rejects(buildProviders(config, cwd, false), /Legacy AHK/)
  assert.equal(readFileSync(path('AGENTS.md'), 'utf8'), 'personal')
  assert.equal(existsSync(path('.codex')), false)
  assert.equal(existsSync(path('.harness')), false)
})

test('provider sessions share one claim, acceptance and task evidence', async (t) => {
  const { cwd } = fixture(t)
  const config = await loadConfig(cwd)
  const first = await openDB(config, cwd)
  const otherConfig = { ...config, provider: 'claude-code' as const }
  const driver = new SQLiteDriver(resolveSqlitePath(otherConfig, cwd))
  // Both clients share the test event loop. Never wait synchronously for the first client to commit.
  await driver.execRaw('PRAGMA busy_timeout=0')
  const second = new HarnessDB(driver, otherConfig)
  try {
    const task = await first.addTask({
      slug: 'shared',
      title: 'Shared task',
      acceptance: ['One owner'],
    })
    const claims = await Promise.allSettled([
      first.claimTask(task.id, 'engineer'),
      second.claimTask(task.id, 'engineer'),
    ])
    assert.equal(claims.filter((c) => c.status === 'fulfilled' && c.value).length, 1)
    for (const result of claims)
      if (result.status === 'rejected') assert.match(String(result.reason), /locked|SQLITE_BUSY/)
    assert.equal(await second.claimTask(task.id, 'engineer'), null)
    assert.equal((await second.getTaskById(task.id))?.claim_generation, 1)
    assert.equal((await second.getTaskAcceptance(task.id))[0].criterion, 'One owner')
    const action = await first.startAction(task.id, 'explorer')
    await first.completeAction(action.id, 'Paths verified')
    assert.equal((await second.getAction(action.id))?.agent, 'explorer')
  } finally {
    await second.close()
    await first.close()
  }
})

test('multi sync preserves custom transports, permissions and edited reserved skills', async (t) => {
  const { cwd, path } = fixture(t)
  const config = await loadConfig(cwd)
  await buildProviders(config, cwd, false)
  const custom = {
    '.claude/settings.local.json': '{"permissions":{"deny":["Write"]}}',
    '.mcp.json': '{"mcpServers":{"agent-harness-kit":{"command":"wrapper"}}}',
    '.codex/config.toml': '[mcp_servers.agent-harness-kit]\ncommand = "wrapper"\n',
    '.agents/skills/ahk-review/SKILL.md': '# Team review',
  }
  for (const [file, contents] of Object.entries(custom)) writeFileSync(path(file), contents)
  const report = await buildProviders(config, cwd, false)
  assert.ok(report.skills.preserved.includes('.agents/skills/ahk-review/SKILL.md'))
  for (const [file, contents] of Object.entries(custom))
    assert.equal(readFileSync(path(file), 'utf8'), contents)
})

test('invalid secondary settings stop sync without rewriting other targets', async (t) => {
  const { cwd, path } = fixture(t)
  const config = await loadConfig(cwd)
  mkdirSync(path('.claude'))
  const original = '{"permissions":{"allow":"not an array"}}'
  writeFileSync(path('.claude/settings.local.json'), original)
  await assert.rejects(buildProviders(config, cwd, false), /invalid settings or permissions/)
  assert.equal(readFileSync(path('.claude/settings.local.json'), 'utf8'), original)
  assert.equal(existsSync(path('.codex')), false)
})

test('a secondary provider edit invalidates the joint synchronization plan', async (t) => {
  const { cwd, path } = fixture(t)
  const service = new MaintenanceService(cwd)
  t.after(() => service.dispose())
  const plan = await service.execute('sync.plan')
  assert.equal(plan.ok, true)
  mkdirSync(path('.claude/agents'), { recursive: true })
  writeFileSync(path('.claude/agents/explorer.md'), 'customized')
  const result = await service.execute('sync.apply', { planId: plan.data!.planId })
  assert.equal(result.code, 'stale_plan')
  assert.equal(existsSync(path('.codex')), false)
})

test('five distinct native roots share one guide, including either OpenCode variant', async (t) => {
  for (const variant of ['opencode', 'opencode-v2'] as const) {
    const { cwd } = fixture(t, ['claude-code', 'codex-cli', 'cursor', 'grok-cli', variant])
    const config = await loadConfig(cwd)
    const result = await buildProviders(config, cwd, false)
    assert.equal(result.agents.created.length, 20)
    assert.deepEqual(result.derived.created.sort(), ['AGENTS.md', 'CLAUDE.md'])
    const again = await buildProviders(config, cwd, false)
    assert.deepEqual(again.agents.created, [])
    for (const provider of selectedProviders(config)) {
      assert.ok(
        generationPlan(cwd, { ...config, provider })
          .inspect()
          .every((file) => file.status === 'current')
      )
    }
  }
})

test('an existing V2-only role blocks generation of conflicting V1 defaults', async (t) => {
  const { cwd, path } = fixture(t, ['codex-cli', 'opencode'])
  const config = await loadConfig(cwd)
  mkdirSync(path('.opencode/agents'), { recursive: true })
  const original = '---\npermissions: []\n---\nCustom role'
  writeFileSync(path('.opencode/agents/reviewer.md'), original)
  await assert.rejects(buildProviders(config, cwd, true), /Review the OpenCode variant/)
  assert.equal(readFileSync(path('.opencode/agents/reviewer.md'), 'utf8'), original)
  assert.equal(existsSync(path('.codex')), false)
})

test('v1 refuses JSONC before changing any provider or losing native settings', async (t) => {
  const { cwd, path } = fixture(t, ['codex-cli', 'opencode'])
  const input =
    '{// preserve this\n"model":"my-model","mcp":{"custom":{"type":"local","command":["wrapper"]}}}'
  writeFileSync(path('opencode.json'), input)
  const config = await loadConfig(cwd)
  await assert.rejects(buildProviders(config, cwd, false), /strict JSON/)
  assert.equal(readFileSync(path('opencode.json'), 'utf8'), input)
  assert.equal(existsSync(path('.codex')), false)
})
