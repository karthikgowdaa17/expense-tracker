import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client, type InStatement, type InValue, type ResultSet } from '@libsql/client';
import { migrations } from './migrations';

/**
 * Database access for the API.
 *
 * - Production (Vercel): set TURSO_DATABASE_URL (libsql://...) and TURSO_AUTH_TOKEN.
 * - Local development: with no TURSO_DATABASE_URL, the existing SQLite file at
 *   server/data/expense-tracker.db is used (created on first run; git-ignored).
 *
 * The API mirrors the small subset of better-sqlite3 the repositories used
 * (prepare().get/all/run), but every call is async.
 */

const LOCAL_DB_DIR = path.join(process.cwd(), 'server', 'data');
const LOCAL_DB_URL = `file:${path.join(LOCAL_DB_DIR, 'expense-tracker.db')}`;

let client: Client | null = null;
let readyPromise: Promise<void> | null = null;

function getClient(): Client {
  if (!client) {
    const url = process.env.TURSO_DATABASE_URL || LOCAL_DB_URL;
    if (!process.env.TURSO_DATABASE_URL && process.env.VERCEL) {
      throw new Error('TURSO_DATABASE_URL is not set. Add it in the Vercel project environment variables.');
    }
    // The local database is git-ignored, so a fresh clone has no data folder yet.
    if (!process.env.TURSO_DATABASE_URL) fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
    client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
  }
  return client;
}

function toArgs(args: unknown[]): InValue[] {
  return args.map((a) => (a === undefined ? null : (a as InValue)));
}

function toObjects<T>(rs: ResultSet): T[] {
  return rs.rows.map((row) => {
    const obj: Record<string, unknown> = {};
    rs.columns.forEach((col, i) => {
      obj[col] = row[i];
    });
    return obj as T;
  });
}

/** Apply any migrations that have not run yet. Safe to call repeatedly. */
export async function runMigrations(log = false): Promise<void> {
  const c = getClient();
  if (c.protocol === 'file') {
    await c.execute('PRAGMA foreign_keys = ON');
  }
  await c.execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  const applied = new Set(
    toObjects<{ filename: string }>(await c.execute('SELECT filename FROM schema_migrations')).map((r) => r.filename),
  );
  for (const { filename, sql } of migrations) {
    if (applied.has(filename)) continue;
    if (log) console.log(`[Migration] Applying: ${filename}`);
    await c.executeMultiple(sql);
    await c.execute({ sql: 'INSERT OR IGNORE INTO schema_migrations (filename) VALUES (?)', args: [filename] });
  }
  if (log) console.log('[Migration] All migrations up to date');
}

function ready(): Promise<void> {
  if (!readyPromise) {
    readyPromise = runMigrations().catch((err) => {
      readyPromise = null; // retry on the next request
      throw err;
    });
  }
  return readyPromise;
}

export interface RunResult {
  changes: number;
}

export const db = {
  prepare(sql: string) {
    return {
      async get<T = any>(...args: unknown[]): Promise<T | undefined> {
        await ready();
        const rs = await getClient().execute({ sql, args: toArgs(args) });
        return toObjects<T>(rs)[0];
      },
      async all<T = any>(...args: unknown[]): Promise<T[]> {
        await ready();
        const rs = await getClient().execute({ sql, args: toArgs(args) });
        return toObjects<T>(rs);
      },
      async run(...args: unknown[]): Promise<RunResult> {
        await ready();
        const rs = await getClient().execute({ sql, args: toArgs(args) });
        return { changes: rs.rowsAffected };
      },
    };
  },

  /** Run several statements atomically (all succeed or none do). */
  async batch(statements: { sql: string; args: unknown[] }[]): Promise<RunResult[]> {
    await ready();
    const stmts: InStatement[] = statements.map((s) => ({ sql: s.sql, args: toArgs(s.args) }));
    const results = await getClient().batch(stmts, 'write');
    return results.map((rs) => ({ changes: rs.rowsAffected }));
  },
};
