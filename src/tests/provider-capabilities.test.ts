import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { runCapabilities } from '../commands/capabilities'
import { applyConfigDefaults } from '../commands/init-helpers'
import { runMigrate } from '../commands/migrate'
import { capabilityProviders, providerCapabilities } from '../core/provider-capabilities'

test('capabilities describes AHK defaults and actionable limitations for each provider', (t) => {
  const log = t.mock.method(console, 'log', () => {})
  runCapabilities({ json: true })
  const result = JSON.parse(log.mock.calls[0].arguments[0])
  assert.deepEqual(result.providers, capabilityProviders.map(providerCapabilities))
  assert.equal(result.providers.length, 6)
  const codex = providerCapabilities('codex-cli').capabilities
  assert.equal(codex.readOnlyAgents.level, 'instruction-only')
  assert.match(codex.skills.detail, /.agents\/skills/)
  assert.equal(providerCapabilities('grok-cli').capabilities.notificationHooks.level, 'unsupported')
  assert.equal(providerCapabilities('cursor').capabilities.readOnlyAgents.level, 'native')
  runCapabilities({ provider: 'opencode-v2' })
  assert.match(log.mock.calls[1].arguments[0], /Manual checks[\s\S]*mcp.servers/)
  assert.throws(() => runCapabilities({ provider: 'constructor' }), /Unknown provider/)
})

test('migration preview compares providers and preserves project bytes even on a blocked migration', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'ahk-preview-'))
  const exitCode = process.exitCode
  t.after(() => {
    process.exitCode = exitCode
    rmSync(cwd, { recursive: true, force: true })
  })
  const file = 'agent-harness-kit.config.json'
  const input = JSON.stringify(
    applyConfigDefaults({
      name: 'sample',
      description: 'sample',
      docsPath: './docs',
      provider: 'opencode-v2',
    })
  )
  writeFileSync(join(cwd, file), input)
  const log = t.mock.method(console, 'log', () => {})
  const opts = { dryRun: true, json: true }
  await runMigrate(cwd, { ...opts, to: 'codex-cli' })
  const preview = JSON.parse(log.mock.calls[0].arguments[0])
  assert.equal(preview.from, 'opencode-v2')
  assert.equal(preview.target.provider, 'codex-cli')
  assert.ok(preview.changes.some((change: { key: string }) => change.key === 'readOnlyAgents'))
  assert.deepEqual(preview.blockers, [])
  assert.ok(!preview.files.some((f: { path: string }) => f.path === '.codex/agents/default.toml'))
  assert.ok(preview.locations.includes('.codex/config.toml'))
  await runMigrate(cwd, { ...opts, to: 'opencode' })
  assert.match(JSON.parse(log.mock.calls[1].arguments[0]).blockers[0], /backup/)
  assert.equal(process.exitCode, 1)
  await assert.rejects(runMigrate(cwd, opts), /--to/)
  await assert.rejects(runMigrate(cwd, { ...opts, to: 'invalid' }), /Unknown provider/)
  await assert.rejects(runMigrate(cwd, { to: 'cursor', json: true }), /--dry-run/)
  assert.deepEqual(readdirSync(cwd), [file])
  assert.equal(readFileSync(join(cwd, file), 'utf8'), input)
})
