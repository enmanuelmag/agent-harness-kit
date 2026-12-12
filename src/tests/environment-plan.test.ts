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
import { applyChanges, rollbackPlan } from '@/core/generation-transaction'
import { MaintenanceService } from '@/core/maintenance/operations'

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
