import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { applyConfigDefaults } from '../commands/init-helpers'
import { getDoctorStatus } from '../core/doctor'
import { CodexCliMaterializer } from '../core/materializer/codex-cli'

function fixture() {
  const cwd = mkdtempSync(join(process.cwd(), '.tmp-codex-v4-'))
  const config = applyConfigDefaults({ name: 'Codex test', description: 'test', provider: 'codex-cli', docsPath: './docs', scope: 'local' })
  writeFileSync(join(cwd, 'agent-harness-kit.config.json'), JSON.stringify(config))
  return { cwd, config }
}

test('Codex generates three unpinned specialists and leaves native model settings alone', async () => {
  const { cwd, config } = fixture()
  try {
    const report = await new CodexCliMaterializer().build(config, cwd)
    assert.equal(report.agents.created.length, 3)
    for (const entry of report.agents.created) {
      const text = readFileSync(join(cwd, entry), 'utf8')
      assert.match(text, /description = """\n\S/)
      assert.doesNotMatch(text, /^model(?:_reasoning_effort)?\s*=/m)
    }
    assert.equal(existsSync(join(cwd, '.codex/agents/default.toml')), false)
    assert.match(readFileSync(join(cwd, 'AGENTS.md'), 'utf8'), /Do not spawn another Engineer/)
    const nativeConfig = join(cwd, '.codex/config.toml')
    assert.doesNotMatch(readFileSync(nativeConfig, 'utf8'), /^model(?:_reasoning_effort)?\s*=/m)
    writeFileSync(nativeConfig, 'model = "user-choice"\nmodel_reasoning_effort = "high"\n')
    await new CodexCliMaterializer().build(config, cwd)
    assert.match(readFileSync(nativeConfig, 'utf8'), /^model = "user-choice"/m)
    assert.ok((await getDoctorStatus(cwd)).agents.every(agent => agent.status === 'ok'))
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('legacy roles require explicit force and survive in a backup', async () => {
  const { cwd, config } = fixture()
  try {
    const materializer = new CodexCliMaterializer()
    await materializer.build(config, cwd)
    const legacy = '.codex/agents/builder.toml'
    writeFileSync(join(cwd, legacy), 'custom legacy')
    await assert.rejects(materializer.build(config, cwd), /Legacy AHK agent files require migration/)
    assert.equal(readFileSync(join(cwd, legacy), 'utf8'), 'custom legacy')
    const report = await materializer.build(config, cwd, { force: true })
    assert.equal(readFileSync(join(report.agents.backupDir!, legacy), 'utf8'), 'custom legacy')
    assert.equal(existsSync(join(cwd, legacy)), false)
    await materializer.build(config, cwd)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})
