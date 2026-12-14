import assert from 'node:assert/strict'
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { checkProject } from '@/commands/check'
import { loadConfig } from '@/core/config'
import { generationPlan, stateFile } from '@/core/generation-state'
import { MaintenanceService } from '@/core/maintenance/operations'
import { capabilityProviders } from '@/core/provider-capabilities'

for (const provider of capabilityProviders) {
  test(`generation checks for ${provider} preserve user edits and track verified templates`, async (t) => {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ahk-generation-')))
    const service = new MaintenanceService(cwd, { homeDir: join(cwd, 'home') })
    t.after(async () => {
      await service.dispose()
      rmSync(cwd, { recursive: true, force: true })
    })
    const result = await service.execute('init', {
      name: 'Test',
      description: 'Fixture',
      provider,
      storageScope: 'local',
      configFormat: 'json',
    })
    assert.equal(result.ok, true, result.message)
    const config = await loadConfig(cwd)
    const state = join(cwd, stateFile)
    const original = readFileSync(state, 'utf8')
    const files = JSON.parse(original).providers[provider]
    assert.equal(Object.keys(files).length, provider === 'claude-code' ? 6 : provider.startsWith('opencode') ? 5 : 4)
    assert.deepEqual(checkProject(cwd, config).findings, [])
    const changed = { ...config, project: { ...config.project, name: 'Renamed' } }
    assert.ok(
      generationPlan(cwd, changed)
        .inspect()
        .some((f) => f.path === 'AGENTS.md' && f.status === 'outdated')
    )
    const path = Object.keys(files).find((key) => key.includes('/reviewer.'))!
    appendFileSync(join(cwd, path), '\n# private instruction\n')
    const report = checkProject(cwd, config)
    assert.equal(report.ok, true)
    assert.equal(report.findings[0].status, 'customized')
    const build = await service.execute('build', {})
    assert.equal(build.ok, true, build.message)
    assert.equal(readFileSync(state, 'utf8'), original)
    assert.match(readFileSync(join(cwd, path), 'utf8'), /private instruction/)
    rmSync(state)
    assert.equal(checkProject(cwd, config).findings[0].status, 'unverified')
    rmSync(join(cwd, path))
    assert.equal(checkProject(cwd, config).ok, false)
    writeFileSync(state, '{"schemaVersion":99}')
    assert.throws(() => checkProject(cwd, config), /Invalid or incompatible/)
    assert.equal((await service.execute('build', {})).ok, false)
    assert.throws(() => readFileSync(join(cwd, path)), /ENOENT/)
  })
}

test('check flags an unusable transport without exposing its native settings', async (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ahk-mcp-check-')))
  const service = new MaintenanceService(cwd)
  t.after(async () => {
    await service.dispose()
    rmSync(cwd, { recursive: true, force: true })
  })
  const result = await service.execute('init', {
    name: 'Test',
    description: 'Fixture',
    provider: 'claude-code',
    storageScope: 'local',
  })
  assert.ok(result.ok, result.message)
  writeFileSync(
    join(cwd, '.mcp.json'),
    JSON.stringify({ mcpServers: { 'agent-harness-kit': { args: ['private-token'] } } })
  )
  const report = checkProject(cwd, await loadConfig(cwd))
  assert.equal(report.ok, false)
  assert.equal(report.findings[0].status, 'mcp-invalid')
  assert.doesNotMatch(JSON.stringify(report), /private-token/)
})
