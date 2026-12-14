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

import { checkProject } from '@/commands/check'
import { loadConfig } from '@/core/config'
import { generationPlan } from '@/core/generation-state'
import { applyChanges, digest, rollbackPlan } from '@/core/generation-transaction'
import { MaintenanceService } from '@/core/maintenance/operations'
import { retiredEngineer } from '@/core/materializer/retired-engineer'

function fixture(t: TestContext) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ahk-environment-')))
  const service = new MaintenanceService(cwd)
  t.after(async () => {
    await service.dispose()
    rmSync(cwd, { recursive: true, force: true })
  })
  async function plan(op: string, args: Record<string, unknown> = {}) {
    const result = await service.execute(op + '.plan', args)
    assert.ok(result.ok, result.message)
    return {
      data: result.data!,
      apply: async () => service.execute(op + '.apply', { planId: result.data!.planId }),
    }
  }
  return { cwd, plan, service }
}

test('adoption is read-only until apply, preserves native resources and can be rolled back', async (t) => {
  const { cwd, plan } = fixture(t)
  const native = join(cwd, '.codex/config.toml')
  mkdirSync(join(cwd, '.codex'))
  const content =
    'model = "personal"\n[mcp_servers.agent-harness-kit]\ncommand = "my-wrapper"\nenv = { TOKEN = "private-value" }\n'
  writeFileSync(native, content)
  writeFileSync(join(cwd, 'AGENTS.md'), 'Existing instructions')
  const before = readdirSync(cwd, { recursive: true })
  const p = await plan('adopt')
  assert.deepEqual(readdirSync(cwd, { recursive: true }), before)
  assert.doesNotMatch(JSON.stringify(p.data), /private-value/)
  const result = await p.apply()
  assert.ok(result.ok, result.message)
  assert.equal(readFileSync(native, 'utf8'), content)
  assert.equal(readFileSync(join(cwd, 'AGENTS.md'), 'utf8'), 'Existing instructions')
  assert.equal((await loadConfig(cwd)).provider, 'codex-cli')
  const again = await plan('upgrade')
  assert.deepEqual(again.data.files, [])
  const rollback = await plan('rollback')
  assert.ok((await rollback.apply()).ok)
  assert.equal(existsSync(join(cwd, 'agent-harness-kit.config.json')), false)
  assert.equal(readFileSync(native, 'utf8'), content)
})

test('upgrade combines independent edits, and rollback refuses later changes', async (t) => {
  const { cwd, plan } = fixture(t)
  const adopted = await (
    await plan('adopt', { provider: 'codex-cli,claude-code', name: 'Original' })
  ).apply()
  assert.ok(adopted.ok, adopted.message)
  const guide = join(cwd, 'AGENTS.md')
  appendFileSync(guide, '\nUser note\n')
  const file = join(cwd, 'agent-harness-kit.config.json')
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll('Original', 'Renamed'))
  const p = await plan('upgrade')
  assert.deepEqual(p.data.conflicts, [])
  const upgrade = await p.apply()
  assert.ok(upgrade.ok, upgrade.message)
  assert.match(readFileSync(guide, 'utf8'), /Renamed/)
  assert.match(readFileSync(guide, 'utf8'), /User note/)
  assert.deepEqual((await plan('upgrade')).data.files, [])
  appendFileSync(guide, 'later')
  const restore = await plan('rollback')
  assert.ok((restore.data.conflicts as string[]).includes('AGENTS.md'))
  assert.equal((await restore.apply()).ok, false)
  assert.match(readFileSync(guide, 'utf8'), /later$/)
})

test('upgrade blocks overlapping edits and stale plans before writing', async (t) => {
  const { cwd, plan } = fixture(t)
  assert.ok((await (await plan('adopt', { provider: 'cursor', name: 'Original' })).apply()).ok)
  const guide = join(cwd, 'AGENTS.md')
  const file = join(cwd, 'agent-harness-kit.config.json')
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll('Original', 'NewName'))
  const old = await plan('upgrade')
  const custom = readFileSync(guide, 'utf8').replaceAll('Original', 'Private')
  writeFileSync(guide, custom)
  assert.equal((await old.apply()).code, 'stale_plan')
  const report = checkProject(cwd, await loadConfig(cwd))
  assert.equal(report.ok, false)
  assert.ok(report.findings.some((f) => f.status === 'needs-reconciliation'))
  const conflict = await plan('upgrade')
  assert.ok((conflict.data.conflicts as string[]).length)
  assert.equal((await conflict.apply()).ok, false)
  assert.equal(readFileSync(guide, 'utf8'), custom)
  assert.ok(generationPlan(cwd, await loadConfig(cwd)).base('AGENTS.md'))
})

test('a failed verification restores all bytes and excludes incomplete backups from rollback', (t) => {
  const { cwd } = fixture(t)
  const original = Buffer.from('initial')
  writeFileSync(join(cwd, 'AGENTS.md'), original)
  assert.throws(
    () =>
      applyChanges(
        cwd,
        [
          { path: 'AGENTS.md', before: original, after: Buffer.from('modified') },
          { path: 'CLAUDE.md', before: null, after: Buffer.from('created') },
        ],
        () => {
          throw new Error('verify failure')
        }
      ),
    /verify failure/
  )
  assert.deepEqual(readFileSync(join(cwd, 'AGENTS.md')), original)
  assert.equal(existsSync(join(cwd, 'CLAUDE.md')), false)
  assert.throws(() => rollbackPlan(cwd), /No matching/)
})

test('adoption rejects ambiguous variants and duplicate selection, re-adoption is inert', async (t) => {
  const { cwd, plan, service } = fixture(t)
  mkdirSync(join(cwd, '.opencode'))
  assert.equal((await service.execute('adopt.plan')).ok, false)
  assert.equal((await service.execute('adopt.plan', { provider: 'cursor,cursor' })).ok, false)
  assert.ok((await (await plan('adopt', { provider: 'cursor' })).apply()).ok)
  assert.deepEqual((await plan('adopt', { provider: 'codex-cli' })).data.files, [])
})

test('a customized destination prevents provider migration before writes', async (t) => {
  const { cwd, plan } = fixture(t)
  assert.ok((await (await plan('adopt', { provider: 'codex-cli' })).apply()).ok)
  mkdirSync(join(cwd, '.cursor/agents'), { recursive: true })
  const path = join(cwd, '.cursor/agents/reviewer.md')
  writeFileSync(path, 'Local reviewer')
  const migration = await plan('migrate.provider', { to: 'cursor', force: true })
  assert.equal((await migration.apply()).code, 'custom_files')
  assert.equal(readFileSync(path, 'utf8'), 'Local reviewer')
  assert.equal((await loadConfig(cwd)).provider, 'codex-cli')
})

test('updating an edited skill keeps its changes and does not trust arbitrary paths in a backup', async (t) => {
  const { cwd, plan } = fixture(t)
  const result = await (await plan('adopt', { provider: 'codex-cli' })).apply()
  assert.ok(result.ok, result.message)
  const skill = join(cwd, '.agents/skills/ahk-ask/SKILL.md')
  appendFileSync(skill, '\nPrivate local customization')
  const preview = await plan('upgrade')
  assert.deepEqual(preview.data.conflicts, [])
  assert.ok((preview.data.preserved as string[]).includes('.agents/skills/ahk-ask/SKILL.md'))
  assert.ok((await preview.apply()).ok)
  assert.match(readFileSync(skill, 'utf8'), /Private local customization/)
  const path = join(cwd, '.harness/backups', String(result.data!.backup), 'manifest.json')
  writeFileSync(
    path,
    JSON.stringify([{ path: '../outside', before: null, after: null, mode: 384 }])
  )
  assert.throws(() => rollbackPlan(cwd, String(result.data!.backup)), /Unexpected generated path/)
})

test('adopt ignores empty provider directories and preserves inherited sandbox policy', async (t) => {
  const { cwd, service, plan } = fixture(t)
  mkdirSync(join(cwd, '.codex'))
  assert.equal((await service.execute('adopt.plan')).ok, false)
  const path = join(cwd, '.codex/config.toml')
  writeFileSync(path, 'model = "custom"\n')
  const p = await plan('adopt')
  assert.ok((await p.apply()).ok)
  assert.match(readFileSync(path, 'utf8'), /model = "custom"/)
  assert.doesNotMatch(readFileSync(path, 'utf8'), /sandbox_mode|default_tools_approval_mode/)
  assert.match(JSON.stringify((await plan('rollback')).data.notices), /project ID/)
})

test('upgrade retires only exact 4.1.0 duplicates across providers and rollback restores them', async t => {
  const { cwd, plan } = fixture(t)
  const provider = 'claude-code,codex-cli,cursor,grok-cli,opencode-v2'
  const adopted = await (await plan('adopt', { provider, name: 'Example' })).apply()
  assert.ok(adopted.ok, adopted.message)
  const guide = readFileSync(join(cwd, 'AGENTS.md'), 'utf8')
  assert.match(guide, /Do not spawn another Engineer/)
  // SHA-256 of the published 4.1.0 CLI output for project "Example".
  const hashes = {
    'codex-cli': 'd001ba2feff76454e5fb051d844ab4d6ce27ae89579e512740e78d2555df2a10',
    cursor: 'c368f2d8855a21d1690b1f05e7f1c7e8415f058b8de7de3713246e697f01b00d',
    'grok-cli': '1ab6eeedcb28049c6c3142453ad8a4586cdac3f2c716785a4cbeb6751a5d7e5e',
  }
  const copies = (['codex-cli', 'cursor', 'grok-cli'] as const).map(host => {
    const copy = retiredEngineer(host, 'Example')!
    assert.equal(digest(Buffer.from(copy.content)), hashes[host])
    assert.equal(existsSync(join(cwd, copy.path)), false)
    writeFileSync(join(cwd, copy.path), copy.content)
    return copy
  })
  const inherited = copies[0].content.replace('sandbox_mode = "danger-full-access"\n', '')
  assert.ok(copies[0].matches(Buffer.from(inherited.replaceAll('\n', '\r\n'))))
  assert.ok(!copies[0].matches(Buffer.from(inherited + '# local')))
  const stale = await plan('upgrade')
  const file = join(cwd, copies[0].path)
  appendFileSync(file, '# custom')
  assert.equal((await stale.apply()).code, 'stale_plan')
  const custom = await plan('upgrade')
  assert.ok((custom.data.preserved as string[]).includes(copies[0].path))
  assert.ok((await custom.apply()).ok)
  assert.match(readFileSync(file, 'utf8'), /# custom$/)
  assert.ok((await (await plan('rollback')).apply()).ok)
  writeFileSync(file, copies[0].content)
  const preview = await plan('upgrade')
  for (const copy of copies) assert.ok(existsSync(join(cwd, copy.path)))
  assert.ok((await preview.apply()).ok)
  for (const copy of copies) assert.equal(existsSync(join(cwd, copy.path)), false)
  assert.ok(existsSync(join(cwd, '.claude/agents/engineer.md')))
  assert.ok(existsSync(join(cwd, '.opencode/agents/engineer.md')))
  assert.deepEqual((await plan('upgrade')).data.files, [])
  assert.ok((await (await plan('rollback')).apply()).ok)
  for (const copy of copies) assert.equal(readFileSync(join(cwd, copy.path), 'utf8'), copy.content)
})

test('upgrade fills missing primary selectors and respects native choices', async t => {
  const { cwd, plan } = fixture(t)
  assert.ok((await (await plan('adopt', { provider: 'opencode,claude-code' })).apply()).ok)
  const paths = [['opencode.json', 'default_agent'], ['.claude/settings.json', 'agent']]
  for (const [path, key] of paths) {
    const file = join(cwd, path)
    const settings = JSON.parse(readFileSync(file, 'utf8'))
    delete settings[key]
    writeFileSync(file, JSON.stringify(settings))
  }
  assert.ok((await (await plan('upgrade')).apply()).ok)
  for (const [path, key] of paths) {
    const file = join(cwd, path)
    const settings = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(settings[key], 'engineer')
    settings[key] = 'personal'
    writeFileSync(file, JSON.stringify(settings))
  }
  assert.deepEqual((await plan('upgrade')).data.files, [])
  for (const role of ['engineer', 'explorer', 'consultant', 'reviewer']) {
    const content = readFileSync(join(cwd, '.opencode/agents', role + '.md'), 'utf8')
    assert.match(content, role === 'engineer' ? /^mode: primary$/m : /^mode: subagent$/m)
  }
})
