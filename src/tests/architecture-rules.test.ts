import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test, type TestContext } from 'node:test'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'

import { loadConfig } from '@/core/config'
import { openDB } from '@/core/db'
import { agentsMd, claudeMd } from '@/core/materializer/templates'
import { createMcpServer, dispatch } from '@/core/mcp-server'

import type { ArchitectureRule } from '@/types'

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'ahk-architecture-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  function read(architecture?: unknown) {
    const project = { name: 'Example', description: 'Demo' }
    writeFileSync(join(cwd, 'agent-harness-kit.config.json'), JSON.stringify({ project, architecture }))
    return loadConfig(cwd)
  }
  return { cwd, read }
}

const rule = { id: 'domain-isolation', description: 'Keep infrastructure out of domain imports.' }

describe('architecture rules', () => {
  test('empty and omitted rules produce identical project guides', async t => {
    const { read } = fixture(t)
    const original = await read()
    for (const shape of [{}, { rules: [] }]) {
      const empty = await read(shape)
      for (const guide of [agentsMd, claudeMd]) {
        assert.equal(guide(empty), guide(original))
        assert.doesNotMatch(guide(empty), /Architecture rules/)
      }
    }
  })

  test('both guides distinguish mandatory proof, advisory and independent review without executing checks', async t => {
    const { cwd, read } = fixture(t)
    const sentinel = join(cwd, 'unexpected')
    const verification = `touch "${sentinel}"`
    const config = await read({ rules: [
      { ...rule, severity: 'error', verification, requiresReview: true },
      { id: 'api', description: 'Preserve public interfaces.' },
    ] })
    for (const guide of [agentsMd, claudeMd]) {
      const text = guide(config)
      assert.match(text, /Engineer identifies applicable rules/)
      assert.match(text, /Reviewer compares the diff and evidence/)
      assert.match(text, /rules are advisory/)
      assert.match(text, /AHK_RULE_RESULTS/)
      assert.match(text, /Native health proof is mandatory/)
      assert.ok(text.includes(`\`domain-isolation\` [error] ${rule.description}`))
      assert.ok(text.includes(verification))
      assert.match(text, /Request independent review/)
      assert.match(text, /\x60api\x60 Preserve public interfaces\./)
    }
    assert.equal(existsSync(sentinel), false)
  })

  test('invalid configuration reports the actionable field or rule index', async t => {
    const { read } = fixture(t)
    const invalid: [unknown, RegExp][] = [
      [null, /architecture must be an object/],
      [{ rules: {} }, /architecture.rules must be an array/],
      [{ rules: [null] }, /rules\[0\] must be an object/],
      [{ rules: [rule, rule] }, /rules\[1\].id duplicates/],
      [{ rules: [{ ...rule, id: 'two words' }] }, /rules\[0\].id/],
      [{ rules: [{ ...rule, description: ' ' }] }, /rules\[0\].description/],
      [{ rules: [{ ...rule, verification: 'check\n## heading' }] }, /rules\[0\].verification/],
      [{ rules: [{ ...rule, severity: 'fatal' }] }, /rules\[0\].severity/],
      [{ rules: [{ ...rule, requiresReview: 'yes' }] }, /rules\[0\].requiresReview/],
      [{ rules: [{ ...rule, verify: 'test' }] }, /rules\[0\].verify/],
    ]
    for (const [architecture, error] of invalid) await assert.rejects(read(architecture), error)
  })
})

async function lifecycle(t: TestContext, rules: ArchitectureRule[]) {
  const { cwd, read } = fixture(t)
  const config = await read({ rules })
  const db = await openDB(config, cwd)
  const { id } = await db.addTask({ title: 'Change', slug: 'change' })
  const run = (name: string, args: Record<string, unknown>) => dispatch(name, args, db, cwd, cwd, config)
  function health(...lines: string[]) {
    const windows = process.platform === 'win32'
    const script = windows
      ? ['@echo off', ...lines.map(line => `>>"%AHK_RULE_RESULTS%" echo ${line}`), 'exit /b 0'].join('\r\n')
      : ['#!/bin/sh', ...lines.map(line => `echo '${line}' >> "$AHK_RULE_RESULTS"`), 'exit 0'].join('\n')
    writeFileSync(join(cwd, windows ? 'health.bat' : 'health.sh'), script)
  }
  health()
  await run('tasks.claim', { id, agent: 'engineer' })
  return { db, id, health, config, cwd, close: () => run('tasks.update', { id, status: 'done' }) }
}

test('each mandatory rule requires native proof on the final run; missing, malformed or duplicate proof cannot close', async t => {
  const { db, health, id, close, cwd } = await lifecycle(t, [
    { ...rule, severity: 'error', verification: 'touch secret-value' },
    { ...rule, id: 'privacy', severity: 'error' },
    { ...rule, id: 'style', severity: 'warning' },
  ])
  try {
    const pass = 'domain-isolation=passed'
    await assert.rejects(db.startAction(id, 'custom:architecture-health'), /reserved/)
    const action = await db.startAction(id, 'engineer')
    await assert.rejects(db.writeSection(action.id, 'architecture_results', '{}'), /reserved/)
    await db.completeAction(action.id, 'done')
    for (const lines of [[], [pass], [pass, 'privacy=failed'], [pass, 'privacy=passed=oops'], [pass, pass, 'privacy=passed']]) {
      health(...lines)
      const result = await close()
      assert.equal(result.isError, true)
      assert.match(JSON.stringify(result.content), /AHK_RULE_RESULTS/)
      assert.equal((await db.getTaskById(id))?.status, 'in_progress')
    }
    health(pass, 'privacy=passed', 'style=failed')
    const done = await close()
    assert.equal(done.isError, false)
    assert.match(JSON.stringify(done.content), /Architecture warning/)
    const evidence = await db.getArchitectureEvidence(id)
    assert.deepEqual(evidence.map(e => e.status), ['passed', 'passed', 'failed'])
    const sections = await db.actions.getSections(evidence[0].actionId!)
    assert.equal(sections[0].section_type, 'architecture_results')
    assert.doesNotMatch(sections[0].content, /secret-value/)
    assert.equal(existsSync(join(cwd, 'secret-value')), false)
  } finally { await db.close() }
})

test('architecture review is independent of severity and expires after edits or review-policy changes', async t => {
  const { db, id, config, close } = await lifecycle(t, [{ ...rule, requiresReview: true }])
  async function review() {
    const action = await db.startAction(id, 'reviewer')
    await db.recordReviewVerdict(action.id, 'approved', 'Inspected domain boundaries')
    await db.completeAction(action.id, 'Approved')
  }
  try {
    await assert.rejects(close, /Independent review/)
    await review()
    config.architecture!.rules![0].description = 'Revised boundary'
    await assert.rejects(close, /Independent review/)
    await review()
    const work = await db.startAction(id, 'engineer')
    await db.completeAction(work.id, 'Changed implementation')
    await assert.rejects(close, /Independent review/)
    await review()
    assert.equal((await close()).isError, false)
  } finally { await db.close() }
})

test('required review and proof compose and a diagnostic run cannot authorize final closure', async t => {
  const { db, id, health, config, cwd, close } = await lifecycle(t, [
    { ...rule, severity: 'error', requiresReview: true },
  ])
  try {
    health('domain-isolation=passed')
    await dispatch('health.run', { taskId: id }, db, cwd, cwd, config)
    assert.equal((await db.getArchitectureEvidence(id))[0].status, 'passed')
    await assert.rejects(close, /domain-isolation/)
    const reviewer = await db.startAction(id, 'reviewer')
    await db.recordReviewVerdict(reviewer.id, 'approved', 'Reviewed rule and health checks')
    await db.completeAction(reviewer.id, 'Approved')
    assert.equal(await db.completeTaskWithHealthEvidence(id, 10000), null)
    health()
    assert.equal((await close()).isError, true)
    assert.equal((await db.getArchitectureEvidence(id))[0].status, 'pending')
    health('domain-isolation=passed')
    assert.equal((await close()).isError, false)
  } finally { await db.close() }
})

for (const ext of ['json', 'ts', 'mjs', 'cjs', 'extensionless']) {
  test(`live MCP binds review and health proof to updated ${ext} rules after sync and external edits`, async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'ahk-live-rules-'))
    const file = join(cwd, 'agent-harness-kit.config' + (ext === 'extensionless' ? '' : '.' + ext))
    const write = (rules: ArchitectureRule[]) => {
      const prefix = ext === 'json' ? '' : ext === 'cjs' ? 'module.exports = ' : 'export default '
      writeFileSync(file, prefix + JSON.stringify({
        project: { name: 'Live policy', description: 'Test' }, architecture: { rules },
      }))
    }
    write([])
    const config = await loadConfig(cwd)
    const db = await openDB(config, cwd)
    const server = createMcpServer(config, cwd, db)
    const client = new Client({ name: 'architecture-reload', version: '1' })
    const [a, b] = InMemoryTransport.createLinkedPair()
    const call = async (name: string, args: Record<string, unknown> = {}, failure = false) => {
      const result = await client.callTool({ name, arguments: args })
      assert.equal(!!result.isError, failure, name + ' ' + JSON.stringify(result.content))
      return result
    }
    try {
      await server.connect(b)
      await client.connect(a)
      const { id } = await db.addTask({ slug: 'live', title: 'Live' })
      const windows = process.platform === 'win32'
      const script = join(cwd, windows ? 'health.bat' : 'health.sh')
      writeFileSync(script, windows ? '@echo off\r\nexit /b 0\r\n' : '#!/bin/sh\nexit 0\n')
      await call('tasks.claim', { id, agent: 'engineer' })
      const review = { ...rule, requiresReview: true }
      write([review])
      const plan = await call('ahk.sync.plan')
      const { planId } = (plan.structuredContent as { data: { planId: string } }).data
      await call('ahk.sync.apply', { planId })
      // The open DB must know the new policy even before another task tool runs.
      await assert.rejects(db.beginVerification(id), /Independent review/)
      const done = (failure: boolean) => call('tasks.update', { id, status: 'done' }, failure)
      assert.match(JSON.stringify((await done(true)).content), /Independent review/)
      const reviewer = await call('actions.start', { taskId: id, agent: 'reviewer' })
      const { actionId } = reviewer.structuredContent as { actionId: number }
      await call('actions.review.verdict', { actionId, verdict: 'approved', evidence: 'Checked imports' })
      await call('actions.complete', { actionId, summary: 'Approved' })
      write([review, { ...rule, id: 'privacy', severity: 'error' }])
      assert.match(JSON.stringify((await done(true)).content), /privacy/)
      assert.equal((await db.getTaskById(id))?.status, 'in_progress')
      writeFileSync(script, windows ? '@echo off\r\n>>"%AHK_RULE_RESULTS%" echo privacy=passed\r\nexit /b 0\r\n'
        : '#!/bin/sh\necho privacy=passed >> "$AHK_RULE_RESULTS"\nexit 0\n')
      rmSync(file)
      assert.match(JSON.stringify((await done(true)).content), /Cannot reload project rules/)
      write([review, { ...rule, id: 'privacy', severity: 'error' }])
      await done(false)
      assert.equal((await db.getTaskById(id))?.status, 'done')
      assert.equal((await db.getArchitectureEvidence(id)).find(e => e.ruleId === 'privacy')?.status, 'passed')
    } finally {
      await client.close()
      await server.close()
      rmSync(cwd, { recursive: true, force: true })
    }
  })
}
