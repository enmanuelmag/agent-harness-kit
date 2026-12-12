import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { MaintenanceService } from '@/core/maintenance/operations'

test('legacy model controls cannot mutate an existing project', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'ahk-v4-models-'))
  const configPath = join(cwd, 'agent-harness-kit.config.json')
  const original = JSON.stringify({ provider: 'codex-cli', project: { name: 'Fixture', description: 'test', docsPath: './docs' }, agentPreferences: { 'codex-cli': { lead: { model: 'custom' } } } })
  writeFileSync(configPath, original)
  const service = new MaintenanceService(cwd, { homeDir: join(cwd, 'home') })
  try {
    for (const operation of ['models', 'models.apply_defaults']) assert.equal((await service.execute(operation)).code, 'unsupported_operation')
    assert.equal((await service.execute('sync.plan', { captureModels: true })).code, 'invalid_input')
    assert.equal(readFileSync(configPath, 'utf8'), original)
  } finally { await service.dispose(); rmSync(cwd, { recursive: true, force: true }) }
})

test('obsolete malformed preferences do not prevent opening the project', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'ahk-v4-old-settings-'))
  const path = join(cwd, 'agent-harness-kit.config.json')
  const original = JSON.stringify({ provider: 'codex-cli', project: { name: 'Fixture', docsPath: './docs' }, agentPreferences: 'obsolete custom metadata' })
  writeFileSync(path, original)
  const service = new MaintenanceService(cwd, { homeDir: join(cwd, 'home') })
  try {
    const result = await service.execute('sync.plan')
    assert.equal(result.ok, true, result.message)
    assert.equal(readFileSync(path, 'utf8'), original)
  } finally { await service.dispose(); rmSync(cwd, { recursive: true, force: true }) }
})
