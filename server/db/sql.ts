import { MIGRATIONS } from './migrations';

/** The little the API needs from a SQL database: Cloudflare D1 in production, node:sqlite locally and in tests. */
export interface Sql {
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Returns the number of rows changed. */
  run(sql: string, params?: unknown[]): Promise<number>;
  /** Runs every statement in one transaction. */
  batch(list: [string, unknown[]][]): Promise<void>;
}

/** The subset of Cloudflare's D1Database used here (the full types live in the Worker's tsconfig). */
export interface D1Like {
  prepare(sql: string): D1StatementLike;
  batch(list: D1StatementLike[]): Promise<unknown>;
}
interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}

export function d1Sql(db: D1Like): Sql {
  const stmt = (sql: string, params: unknown[] = []) => (params.length ? db.prepare(sql).bind(...params) : db.prepare(sql));
  return {
    all: async (sql, params) => (await stmt(sql, params).all<never>()).results,
    run: async (sql, params) => (await stmt(sql, params).run()).meta.changes,
    batch: async (list) => void (list.length && (await db.batch(list.map(([s, p]) => stmt(s, p))))),
  };
}

/** The subset of node:sqlite's DatabaseSync used here. */
export interface SyncDbLike {
  prepare(sql: string): { all(...p: never[]): unknown[]; run(...p: never[]): { changes: number | bigint } };
  exec(sql: string): void;
}

export function syncSql(db: SyncDbLike): Sql {
  const args = (p: unknown[] = []) => p.map((v) => (v === undefined ? null : v)) as never[];
  return {
    all: async (sql, params) => db.prepare(sql).all(...args(params)) as never[],
    run: async (sql, params) => Number(db.prepare(sql).run(...args(params)).changes),
    batch: async (list) => {
      db.exec('BEGIN');
      try {
        for (const [s, p] of list) db.prepare(s).run(...args(p));
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

/** Splits a migration into statements: D1 can't run several at once through prepare(). */
export const statements = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

const migrated = new WeakSet<Sql>();

/** Brings the database up to the latest migration. Cheap after the first call per instance. */
export async function migrate(sql: Sql): Promise<void> {
  if (migrated.has(sql)) return;
  await sql.run('CREATE TABLE IF NOT EXISTS _migrations (id INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const [{ n }] = await sql.all<{ n: number | null }>('SELECT MAX(id) AS n FROM _migrations');
  for (let i = n ?? 0; i < MIGRATIONS.length; i++) {
    await sql.batch([...statements(MIGRATIONS[i]).map((s): [string, unknown[]] => [s, []]), ['INSERT INTO _migrations (id, applied_at) VALUES (?, ?)', [i + 1, new Date().toISOString()]]]);
  }
  migrated.add(sql);
}
