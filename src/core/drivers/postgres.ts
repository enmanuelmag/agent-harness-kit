import postgres from 'postgres'

import { migrateActionsToIntegerIds } from './migrate-actions'
import { removeTraceabilityTables } from './remove-traceability'

import type { DBDriver } from './types'
import type { RemoteDBConfig } from '@/types'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
  id           SERIAL PRIMARY KEY,
  slug         TEXT   NOT NULL UNIQUE,
  title        TEXT   NOT NULL,
  description  TEXT,
  status       TEXT   NOT NULL DEFAULT 'pending'
               CHECK(status IN ('pending','in_progress','done','blocked')),
  assigned_to  TEXT,
  created_at   TEXT   NOT NULL,
  started_at   TEXT,
  completed_at TEXT,
  archived_at  TEXT,
  updated_at   TEXT NOT NULL DEFAULT NOW()
  ,health_run_id TEXT
  ,health_status TEXT
  ,health_started_at TEXT
  ,health_completed_at TEXT
  ,health_log_path TEXT
  ,health_script_path TEXT
  ,execution_mode TEXT NOT NULL DEFAULT 'normal'
  ,claim_generation INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS task_health_runs (
  id TEXT PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  claim_generation INTEGER NOT NULL,
  execution_mode TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('running','passed','failed','superseded')),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  log_path TEXT,
  script_path TEXT
);

CREATE TABLE IF NOT EXISTS task_repairs (
  id SERIAL PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  claim_generation INTEGER NOT NULL,
  failed_health_run_id TEXT NOT NULL REFERENCES task_health_runs(id),
  reason TEXT NOT NULL,
  scope TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL,
  closed_at TEXT,
  final_health_run_id TEXT
);

CREATE TABLE IF NOT EXISTS task_acceptance (
  id        SERIAL  PRIMARY KEY,
  task_id   INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  criterion TEXT    NOT NULL,
  met       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS actions (
  id           SERIAL  PRIMARY KEY,
  task_id      INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  agent        TEXT    NOT NULL
               CHECK(agent IN ('lead','engineer','explorer','consultant','builder','reviewer') OR agent LIKE 'custom:%'),
  status       TEXT    NOT NULL DEFAULT 'in_progress'
               CHECK(status IN ('in_progress','completed','blocked')),
  created_at   TEXT    NOT NULL,
  completed_at TEXT,
  summary      TEXT
);

CREATE TABLE IF NOT EXISTS action_sections (
  id           SERIAL  PRIMARY KEY,
  action_id    INTEGER NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
  section_type TEXT    NOT NULL,
  content      TEXT    NOT NULL,
  created_at   TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_status      ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_actions_task_id   ON actions(task_id);
CREATE INDEX IF NOT EXISTS idx_actions_agent     ON actions(agent);
CREATE INDEX IF NOT EXISTS idx_actions_status    ON actions(status);
`

// Convert SQLite-style ? placeholders to Postgres $1, $2, ...
function toPositional(sql: string): string {
  let i = 0
  return sql.replace(/\?/g, () => `$${++i}`)
}

export class PostgresDriver implements DBDriver {
  private sql: postgres.Sql

  constructor(config: RemoteDBConfig) {
    this.sql = postgres(config.connectionString)
  }

  async ensureSchema(): Promise<void> {
    await this.sql.unsafe(SCHEMA)
    // Migration: add archived_at column (safe to run multiple times)
    try {
      await this.sql.unsafe(`ALTER TABLE tasks ADD COLUMN archived_at TEXT`)
    } catch {
      // Column already exists — ignore
    }
    for (const column of [
      'health_run_id TEXT',
      'health_status TEXT',
      'health_started_at TEXT',
      'health_completed_at TEXT',
      'health_log_path TEXT',
      'health_script_path TEXT',
    ]) {
      try {
        await this.sql.unsafe(`ALTER TABLE tasks ADD COLUMN ${column}`)
      } catch (error) {
        if (!/duplicate column|already exists/i.test(String(error))) throw error
      }
    }
    for (const column of [
      "execution_mode TEXT NOT NULL DEFAULT 'normal'",
      'claim_generation INTEGER NOT NULL DEFAULT 0',
    ]) {
      try {
        await this.sql.unsafe(`ALTER TABLE tasks ADD COLUMN ${column}`)
      } catch (error) {
        if (!/duplicate column|already exists/i.test(String(error))) throw error
      }
    }
    await this.sql.unsafe(
      `CREATE TABLE IF NOT EXISTS task_health_runs (id TEXT PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, claim_generation INTEGER NOT NULL, execution_mode TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT, log_path TEXT, script_path TEXT)`
    )
    await this.sql.unsafe(
      `CREATE TABLE IF NOT EXISTS task_repairs (id SERIAL PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, claim_generation INTEGER NOT NULL, failed_health_run_id TEXT NOT NULL, reason TEXT NOT NULL, scope TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT, final_health_run_id TEXT)`
    )
    // Migration: add updated_at column (safe to run multiple times)
    try {
      await this.sql.unsafe(`ALTER TABLE tasks ADD COLUMN updated_at TEXT NOT NULL DEFAULT NOW()`)
      await this.sql.unsafe(
        `UPDATE tasks SET updated_at = COALESCE(completed_at, started_at, created_at) WHERE updated_at IS NULL OR updated_at = ''`
      )
    } catch {
      // Column already exists — ignore
    }
    // Migration (task #73): actions.id TEXT/UUID -> INTEGER autoincrement,
    // preserving all existing rows. Idempotent — no-op once already migrated.
    await migrateActionsToIntegerIds(this, 'postgres', SCHEMA)
    await removeTraceabilityTables(this, 'postgres')
    // Only widen the constraint shipped by AHK. Keep independent user checks intact.
    const [constraint] = await this.sql.unsafe<{ definition: string }[]>(`
      SELECT pg_get_constraintdef(oid) AS definition
      FROM pg_constraint WHERE conrelid = 'actions'::regclass
        AND contype = 'c' AND conname = 'actions_agent_check'
    `)
    if (!constraint || constraint.definition.includes("'engineer'")) return
    const values = constraint.definition.match(/'[^']*'/g)
    if (values?.join(',') !== "'lead','explorer','consultant','builder','reviewer','custom:%'")
      throw new Error('Review the customized actions_agent_check before upgrading to Engineer.')
    await this.sql.begin(async tx => {
      await tx.unsafe(`ALTER TABLE actions DROP CONSTRAINT actions_agent_check,
        ADD CONSTRAINT actions_agent_check CHECK (
          agent IN ('lead','engineer','explorer','consultant','builder','reviewer') OR agent LIKE 'custom:%'
        )`)
    })
  }

  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const rows = await this.sql.unsafe(
      toPositional(sql),
      params as postgres.ParameterOrJSON<never>[]
    )
    return rows as unknown as T[]
  }

  async queryOne<T>(sql: string, params: unknown[] = []): Promise<T | null> {
    const rows = await this.query<T>(sql, params)
    return rows[0] ?? null
  }

  async insert(sql: string, params: unknown[] = []): Promise<number> {
    const withReturning = toPositional(sql.trimEnd()) + ' RETURNING id'
    const rows = await this.sql.unsafe(withReturning, params as postgres.ParameterOrJSON<never>[])
    return (rows[0] as unknown as { id: number }).id
  }

  async exec(sql: string, params: unknown[] = []): Promise<number> {
    const result = await this.sql.unsafe(
      toPositional(sql),
      params as postgres.ParameterOrJSON<never>[]
    )
    return result.count
  }

  async execRaw(sql: string): Promise<void> {
    await this.sql.unsafe(sql)
  }

  async transaction<T>(fn: (tx: DBDriver) => Promise<T>): Promise<T> {
    let result!: T
    await this.sql.begin(async (txSql) => {
      const txDriver = new PostgresTxDriver(txSql)
      result = await fn(txDriver)
    })
    return result
  }

  async reconnect(): Promise<void> {
    /* no-op — connection pool handles freshness */
  }

  async close(): Promise<void> {
    await this.sql.end()
  }
}

class PostgresTxDriver implements DBDriver {
  constructor(private sql: postgres.TransactionSql) {}

  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const rows = await this.sql.unsafe(
      toPositional(sql),
      params as postgres.ParameterOrJSON<never>[]
    )
    return rows as unknown as T[]
  }

  async queryOne<T>(sql: string, params: unknown[] = []): Promise<T | null> {
    return (await this.query<T>(sql, params))[0] ?? null
  }

  async insert(sql: string, params: unknown[] = []): Promise<number> {
    const withReturning = toPositional(sql.trimEnd()) + ' RETURNING id'
    const rows = await this.sql.unsafe(withReturning, params as postgres.ParameterOrJSON<never>[])
    return (rows[0] as unknown as { id: number }).id
  }

  async exec(sql: string, params: unknown[] = []): Promise<number> {
    const result = await this.sql.unsafe(
      toPositional(sql),
      params as postgres.ParameterOrJSON<never>[]
    )
    return result.count
  }

  async execRaw(sql: string): Promise<void> {
    await this.sql.unsafe(sql)
  }

  async transaction<T>(fn: (tx: DBDriver) => Promise<T>): Promise<T> {
    return fn(this)
  }

  async ensureSchema(): Promise<void> {}
  async reconnect(): Promise<void> {
    /* no-op — connection pool handles freshness */
  }
  async close(): Promise<void> {}
}
