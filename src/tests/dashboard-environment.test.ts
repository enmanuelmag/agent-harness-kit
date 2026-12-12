import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { applyConfigDefaults } from '@/commands/init-helpers'
import { startDashboardServer } from '@/core/dashboard-server'
import { environmentReport } from '@/core/environment-report'

import type { EnvironmentReport } from '@/core/dashboard-environment-types'
import type { HarnessDB } from '@/core/db'
import type { HarnessConfig } from '@/types'

function fixture(t: TestContext) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ahk-panel-')))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const config: HarnessConfig = applyConfigDefaults({
    name: 'Example', description: 'private-value', docsPath: './docs', provider: 'claude-code',
  })
  const db = {
    reconnect: async () => {},
    getTasks: async () => [
      { id: 5, updated_at: '2026-01-01', title: 'private-value' },
      { id: 9, updated_at: '2026-01-02', title: 'private-value' },
    ],
    getArchitectureEvidence: async (taskId: number) => [
      { taskId, ruleId: 'domain', status: 'passed', actionId: 74 },
    ],
  } as unknown as HarnessDB
  return { cwd, config, db }
}

test('empty environment reports missing files and does not initialize a workspace', async t => {
  const { cwd, config, db } = fixture(t)
  const report = await environmentReport(cwd, config, db)
  assert.deepEqual(report.inventory.agents, [])
  assert.deepEqual(report.inventory.skills, [])
  assert.deepEqual(report.rules, [])
  assert.equal(report.diagnostics.length, 1)
  assert.ok(report.diagnostics[0].findings.some(item => item.status === 'missing'))
  assert.deepEqual(readdirSync(cwd), [])
})

test('read-only environment API lists providers, backup names and scoped evidence without loading project code', async t => {
  const { cwd, config, db } = fixture(t)
  config.providers = ['claude-code', 'codex-cli']
  config.architecture = { rules: [
    { id: 'domain', description: 'private-value', severity: 'error', verification: 'private-value' },
    { id: 'review', description: 'private-value', requiresReview: true },
  ] }
  const backup = 'generation-2026-11-12T10-44-26-000Z-11111111-1111-1111-1111-111111111111'
  mkdirSync(join(cwd, '.harness/backups', backup), { recursive: true })
  writeFileSync(join(cwd, '.harness/backups', backup, 'manifest.json'), '{"key":"private-value"}')
  writeFileSync(join(cwd, 'agent-harness-kit.config.js'), 'throw new Error("private-value")')
  writeFileSync(join(cwd, '.mcp.json'), JSON.stringify({ mcpServers: { example: { env: { key: 'private-value' } } } }))
  mkdirSync(join(cwd, '.codex/agents'), { recursive: true })
  writeFileSync(join(cwd, '.codex/agents/default.toml'), 'private-value')
  const before = readdirSync(cwd, { recursive: true })
  const server = await startDashboardServer(db, null, cwd, 18346, () => {}, { cwd, config })
  t.after(() => server.close())
  const endpoint = server.url + '/api/environment'
  const response = await fetch(endpoint)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('access-control-allow-origin'), null)
  const report = await response.json() as EnvironmentReport
  assert.equal(report.capabilities.length, 6)
  assert.deepEqual(report.inventory.servers, [{ name: 'example', path: '.mcp.json' }])
  assert.deepEqual(report.backups, [backup])
  assert.equal(report.diagnostics.length, 2)
  assert.equal(report.selectedTask, 9)
  assert.equal(report.rules[0].status, 'passed')
  assert.equal(report.rules[0].actionId, 74)
  assert.equal(report.rules[1].review, true)
  assert.equal(report.rules[1].status, 'advisory')
  assert.doesNotMatch(JSON.stringify(report), /private-value/)
  assert.equal((await (await fetch(endpoint + '?taskId=5')).json() as EnvironmentReport).selectedTask, 5)
  assert.equal((await fetch(endpoint + '?taskId=abc')).status, 400)
  assert.equal((await fetch(endpoint, { method: 'POST' })).status, 404)
  assert.deepEqual(readdirSync(cwd, { recursive: true }), before)
})

test('partial failure keeps the inventory and suppresses filesystem or database details', async t => {
  const { cwd, config, db } = fixture(t)
  config.architecture = { rules: [{ id: 'guard', description: 'private-value', severity: 'error' }] }
  db.reconnect = async () => { throw new Error('private-value') }
  mkdirSync(join(cwd, '.harness'))
  writeFileSync(join(cwd, '.harness/generation-state.json'), 'private-value')
  writeFileSync(join(cwd, 'AGENTS.md'), 'private-value')
  if (process.platform !== 'win32') symlinkSync(cwd, join(cwd, '.harness/backups'))
  const report = await environmentReport(cwd, config, db)
  assert.equal(report.rules[0].status, 'unavailable')
  assert.equal(report.diagnostics[0].status, 'unknown')
  assert.ok(report.warnings.length >= 2)
  assert.deepEqual(report.inventory.instructions, ['AGENTS.md'])
  assert.deepEqual(report.backups, [])
  assert.doesNotMatch(JSON.stringify(report), /private-value/)
})
