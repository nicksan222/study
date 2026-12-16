/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Opens SQLite connections on the host's SQLite driver.                              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Opens every raw connection, so one module names the driver behind the database.        │
 * │ - Selects the shipped extension-capable library on macOS before the first open.          │
 * │ - Serves a connection to Drizzle's async proxy driver.                                   │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the bundled library in releases and Homebrew SQLite during local development.       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { Database } from 'bun:sqlite';

import type { SqliteProxyExecutors } from 'drizzle-orm/sqlite-proxy';

let configured: Promise<void> | undefined;

/** A synchronous connection in the shape of Bun's driver, which Drizzle's session is written against. */
export type Sqlite = Database;

/** Positional parameters and column values read through Bun's driver. */
export type SqliteBinding = string | number | bigint | boolean | Uint8Array | null;

export type SqliteRow = Record<string, SqliteBinding | undefined>;

/** Open a connection that reads integers as bigint, once the host's SQLite library is selected. */
export async function openSqlite(path: string, access?: 'readonly'): Promise<Sqlite> {
  await configureSqliteRuntime();

  return new Database(
    path,
    access === 'readonly' ? { readonly: true, safeIntegers: true } : { safeIntegers: true }
  );
}

/** Bun uses the restricted system SQLite on macOS unless a full library is selected. */
function configureSqliteRuntime(): Promise<void> {
  if (process.platform !== 'darwin') return Promise.resolve();

  return (configured ??= (async () => {
    const bundled = Bun.fileURLToPath(
      new URL('libsqlite3.dylib', Bun.pathToFileURL(process.execPath))
    );
    let library = bundled;

    if (!(await Bun.file(bundled).exists())) {
      const child = Bun.spawn(['brew', '--prefix', 'sqlite'], { stdout: 'pipe', stderr: 'pipe' });
      const [prefix, stderr, status] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited
      ]);

      if (status !== 0) throw new Error(`Cannot locate SQLite library: ${stderr}`);

      library = Bun.fileURLToPath(
        new URL('lib/libsqlite3.dylib', Bun.pathToFileURL(`${prefix.trim()}/`))
      );
    }

    if (!Database.setCustomSQLite(library))
      throw new Error('Cannot load the extension-capable SQLite library');
  })());
}

export type RowMode = 'array' | 'object';

export type Row = SqliteBinding[] | SqliteRow;

/** Drizzle maps positional rows for typed queries and returns named columns for raw SQL. */
export class LocalSqliteProxy implements SqliteProxyExecutors<{ changes: number }> {
  constructor(private readonly sqlite: Sqlite) {}

  async run(sql: string, params: SqliteBinding[]) {
    return this.sqlite.query(sql).run(...params);
  }

  all(sql: string, params: SqliteBinding[], mode?: 'array'): Promise<SqliteBinding[][]>;
  all(sql: string, params: SqliteBinding[], mode: 'object'): Promise<SqliteRow[]>;
  all(sql: string, params: SqliteBinding[], mode?: RowMode): Promise<Row[]>;
  async all(sql: string, params: SqliteBinding[], mode?: RowMode) {
    const statement = this.sqlite.query(sql);

    return mode === 'object' ? statement.all(...params) : statement.values(...params);
  }

  get(sql: string, params: SqliteBinding[], mode?: 'array'): Promise<SqliteBinding[] | undefined>;
  get(sql: string, params: SqliteBinding[], mode: 'object'): Promise<SqliteRow | undefined>;
  get(sql: string, params: SqliteBinding[], mode?: RowMode): Promise<Row | undefined>;
  async get(sql: string, params: SqliteBinding[], mode?: RowMode) {
    const statement = this.sqlite.query(sql);

    return mode === 'object'
      ? (statement.get(...params) ?? undefined)
      : statement.values(...params)[0];
  }
}
