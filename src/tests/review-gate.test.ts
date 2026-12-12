import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { openDB } from '@/core/db'
import { SQLiteDriver } from '@/core/drivers/sqlite'
import { dispatch } from '@/core/mcp-server'

import type { HarnessConfig } from '@/types'

test('required review binds approval to the active claim and implementation actions', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'ahk-review-'))
  const config: HarnessConfig = {
    project: { name: 'review', description: '', docsPath: './docs' },
    provider: 'claude-code',
    database: { type: 'sqlite' },
    storage: { dir: '.harness', scope: 'local', projectId: 'review', sqlitePath: join(cwd, 'db.sqlite'),
      sections: { toolsUsed: true, filesModified: true, result: true, blockers: true, nextSteps: false } },
    health: { scriptPath: './health.sh', required: true },
    tools: { mcp: { enabled: false, port: 3456 }, scripts: { enabled: false, outputDir: '.harness/scripts' } },
  }
  writeFileSync(join(cwd, 'health.sh'), '#!/bin/sh\nexit 0\n')
  const db = await openDB(config, cwd)
  try {
    const task = await db.addTask({ slug: 'risk', title: 'High risk' })
    await dispatch('tasks.claim', { id: task.id, agent: 'engineer' }, db, cwd, cwd, config)
    await dispatch('tasks.review.require', { taskId: task.id, reason: 'public compatibility' }, db, cwd, cwd, config)
    const work = await db.startAction(task.id, 'engineer')
    await db.completeAction(work.id, 'Implemented')
    await assert.rejects(() => db.beginVerification(task.id), /Independent review/)
    const review = await db.startAction(task.id, 'reviewer')
    await assert.rejects(() => db.writeSection(review.id, 'review_verdict', '{}'), /dedicated/)
    await dispatch('actions.review.verdict', { actionId: review.id, verdict: 'approved', evidence: 'Diff and tests checked' }, db, cwd, cwd, config)
    await db.completeAction(review.id, 'Reviewed')
    await assert.rejects(() => db.startAction(task.id, 'custom:review-policy'))
    const custom = await db.startAction(task.id, 'custom:formatter')
    await assert.rejects(() => db.beginVerification(task.id), /Independent review/)
    await db.completeAction(custom.id, 'Changed formatting')
    await assert.rejects(() => db.beginVerification(task.id), /Independent review/)
    const second = await db.startAction(task.id, 'reviewer')
    await db.recordReviewVerdict(second.id, 'approved', 'Verified custom changes')
    await db.completeAction(second.id, 'Reviewed again')
    await db.writeSection(custom.id, 'result', 'New evidence')
    await assert.rejects(() => db.beginVerification(task.id), /Independent review/)
    const pendingReview = await db.startAction(task.id, 'reviewer')
    await assert.rejects(() => db.beginVerification(task.id), /Independent review/)
    await db.recordReviewVerdict(pendingReview.id, 'blocked', 'Unresolved finding')
    await db.completeAction(pendingReview.id, 'Blocked')
    await assert.rejects(() => db.beginVerification(task.id), /Independent review/)
    const moreWork = await db.startAction(task.id, 'engineer')
    await db.completeAction(moreWork.id, 'Fixed regression')
    await assert.rejects(() => db.beginVerification(task.id), /Independent review/)
    const rereview = await db.startAction(task.id, 'reviewer')
    await db.recordReviewVerdict(rereview.id, 'approved', 'Verified correction')
    await db.completeAction(rereview.id, 'Approved')
    await db.updateTaskStatus(task.id, 'pending')
    await dispatch('tasks.claim', { id: task.id, agent: 'engineer' }, db, cwd, cwd, config)
    await assert.rejects(() => db.beginVerification(task.id), /Independent review/)
    const afterReclaim = await db.startAction(task.id, 'reviewer')
    await db.recordReviewVerdict(afterReclaim.id, 'approved', 'Reviewed current claim')
    await db.completeAction(afterReclaim.id, 'Approved')
    const done = await dispatch('tasks.update', { id: task.id, status: 'done' }, db, cwd, cwd, config)
    assert.equal(done.isError, false)
    assert.equal((await db.getTaskById(task.id))?.status, 'done')
  } finally {
    await db.close()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('review can be required and recorded during audited repair without implementation actions', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'ahk-review-repair-'))
  const config: HarnessConfig = {
    project: { name: 'repair', description: '', docsPath: './docs' },
    provider: 'claude-code', database: { type: 'sqlite' },
    storage: { dir: '.harness', scope: 'local', projectId: 'repair', sqlitePath: join(cwd, 'db.sqlite'),
      sections: { toolsUsed: true, filesModified: true, result: true, blockers: true, nextSteps: false } },
    health: { scriptPath: './health.sh', required: true },
    tools: { mcp: { enabled: false, port: 3456 }, scripts: { enabled: false, outputDir: '.harness/scripts' } },
  }
  writeFileSync(join(cwd, 'health.sh'), '#!/bin/sh\nexit 1\n')
  const db = await openDB(config, cwd)
  try {
    const task = await db.addTask({ slug: 'repair', title: 'Repair' })
    await dispatch('tasks.claim', { id: task.id, agent: 'engineer' }, db, cwd, cwd, config)
    await db.beginRepair(task.id, 'engineer', 'repair health', 'health.sh')
    await db.requireReview(task.id, 'health repair')
    const review = await db.startAction(task.id, 'reviewer')
    await db.recordReviewVerdict(review.id, 'approved', 'Reviewed repair')
    await db.completeAction(review.id, 'Approved')
    writeFileSync(join(cwd, 'health.sh'), '#!/bin/sh\nexit 0\n')
    const done = await dispatch('tasks.update', { id: task.id, status: 'done' }, db, cwd, cwd, config)
    assert.equal(done.isError, false)
  } finally {
    await db.close()
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('v3 SQLite actions retain historical names and sections during engineer migration', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'ahk-role-migration-'))
  const path = join(cwd, 'db.sqlite')
  const old = new SQLiteDriver(path)
  try {
    await old.execRaw(`
      CREATE TABLE tasks (id INTEGER PRIMARY KEY, slug TEXT UNIQUE, title TEXT, description TEXT, status TEXT, assigned_to TEXT, created_at TEXT, started_at TEXT, completed_at TEXT, updated_at TEXT);
      INSERT INTO tasks VALUES (1,'old','Old',NULL,'in_progress','lead','2026-01-01',NULL,NULL,'2026-01-01');
      CREATE TABLE actions (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id), agent TEXT NOT NULL CHECK(agent IN ('lead','explorer','consultant','builder','reviewer') OR agent LIKE 'custom:%'), status TEXT NOT NULL, created_at TEXT NOT NULL, completed_at TEXT, summary TEXT);
      INSERT INTO actions VALUES (1,1,'builder','completed','2026-01-01','2026-01-02','old work');
      CREATE INDEX custom_action_history ON actions(task_id, agent);
      INSERT INTO actions VALUES (29,1,'lead','completed','2026-01-01','2026-01-02','removed');
      DELETE FROM actions WHERE id = 29;
      CREATE TABLE action_sections (id INTEGER PRIMARY KEY AUTOINCREMENT, action_id INTEGER NOT NULL REFERENCES actions(id), section_type TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL);
      INSERT INTO action_sections VALUES (1,1,'result','evidence','2026-01-02');
    `)
    await old.ensureSchema()
    const rows = await old.query<{ agent: string }>('SELECT agent FROM actions WHERE id = 1')
    assert.equal(rows[0].agent, 'builder')
    assert.equal((await old.query<{ content: string }>('SELECT content FROM action_sections WHERE action_id = 1'))[0].content, 'evidence')
    await old.exec("INSERT INTO actions (task_id, agent, status, created_at) VALUES (1, 'engineer', 'in_progress', '2026-01-03')")
    await old.ensureSchema()
    assert.ok(await old.queryOne("SELECT id FROM actions WHERE agent = 'engineer' AND id > 29"))
    assert.ok(await old.queryOne("SELECT name FROM sqlite_master WHERE name = 'custom_action_history'"))
    assert.equal((await old.query('PRAGMA foreign_key_check')).length, 0)
  } finally {
    await old.close()
    rmSync(cwd, { recursive: true, force: true })
  }
})
