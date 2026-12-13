/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Opens SQLite connections on the WebAssembly build of SQLite.                       │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Stands in for `sqlite-runtime.ts` where the server runs without Bun's SQLite driver.   │
 * │ - Gives the WebAssembly engine the synchronous surface of Bun's driver that Drizzle's    │
 * │   session and the database module call.                                                  │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Shares the connection contract with Bun. Opens `:memory:` or a file in the origin        │
 * │ private file system, through the pool of sync access handles a dedicated worker can      │
 * │ hold.                                                                                    │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import type {
  Database,
  PreparedStatement,
  SAHPoolUtil,
  Sqlite3Static
} from '@sqlite.org/sqlite-wasm';

import type { SqliteBinding, SqliteConnection, SqliteRow } from './sqlite-connection.ts';

type Row = SqliteBinding[];

const maxIdleStatements = 100;

type Begin = 'BEGIN' | 'BEGIN DEFERRED' | 'BEGIN IMMEDIATE' | 'BEGIN EXCLUSIVE';

let engine: Promise<Sqlite3Static> | undefined;

let pool: Promise<SAHPoolUtil> | undefined;

/**
 * Open a connection that reads integers as bigint, like the Bun driver's. A path other than
 * `:memory:` names a file in the origin private file system's pool of sync access handles.
 */
export async function openWebSqlite(path: string): Promise<WebSqlite> {
  const sqlite3 = await (engine ??= sqlite3InitModule());

  if (path === ':memory:') return new WebSqlite(sqlite3, new sqlite3.oo1.DB(':memory:'));

  const { OpfsSAHPoolDb } = await webStoragePool();

  return new WebSqlite(sqlite3, new OpfsSAHPoolDb(path));
}

/** The origin private file system's pool, which holds every database file of this worker. */
export async function webStoragePool(): Promise<SAHPoolUtil> {
  const sqlite3 = await (engine ??= sqlite3InitModule());

  // By default a failed install removes the pool's directory, and the database with it.
  return (pool ??= sqlite3.installOpfsSAHPoolVfs({ preserveOnInitFailure: true }));
}

/** Open a writable in-memory connection that takes ownership of a copy of a database image. */
export async function deserializeWebSqlite(bytes: Uint8Array): Promise<WebSqlite> {
  const sqlite3 = await (engine ??= sqlite3InitModule());
  const { capi, wasm } = sqlite3;
  const connection = new WebSqlite(sqlite3, new sqlite3.oo1.DB(':memory:'));
  const image = wasm.allocFromTypedArray(bytes);
  const result = capi.sqlite3_deserialize(
    connection.handle,
    'main',
    image,
    bytes.byteLength,
    bytes.byteLength,
    capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE
  );

  if (result !== capi.SQLITE_OK) {
    connection.close();

    throw new Error(`Cannot open database image: ${capi.sqlite3_js_rc_str(result)}`);
  }

  return connection;
}

class WebSqlite implements SqliteConnection {
  private readonly idle = new Map<string, PreparedStatement>();
  private depth = 0;

  constructor(
    readonly sqlite3: Sqlite3Static,
    readonly handle: Database
  ) {}

  exec(sql: string): void {
    this.attempt(() => this.handle.exec(sql));
  }

  /** Validate eagerly, but let Drizzle retain the SQL independently of its native handle. */
  query(sql: string): WebStatement {
    if (!this.idle.has(sql)) this.cache(sql, this.compile(sql));

    return new WebStatement(this, sql);
  }

  prepare(sql: string): WebStatement {
    return this.query(sql);
  }

  private compile(sql: string): PreparedStatement {
    return this.attempt(() => this.handle.prepare(sql));
  }

  private cache(sql: string, statement: PreparedStatement): void {
    this.idle.get(sql)?.finalize();
    this.idle.set(sql, statement);

    if (this.idle.size > maxIdleStatements) {
      const oldest = this.idle.keys().next();

      if (!oldest.done) {
        this.idle.get(oldest.value)?.finalize();
        this.idle.delete(oldest.value);
      }
    }
  }

  /** Only idle handles can be reused or evicted, even when two cursors share the same SQL. */
  *steps(sql: string, values: SqliteBinding[]): Generator<PreparedStatement, void, unknown> {
    const statement = this.idle.get(sql) ?? this.compile(sql);

    this.idle.delete(sql);

    try {
      if (values.length) this.attempt(() => statement.bind(values));

      while (this.attempt(() => statement.step())) yield statement;
    } catch (error) {
      statement.finalize();

      throw error;
    } finally {
      if (statement.pointer) this.release(sql, statement);
    }
  }

  private release(sql: string, statement: PreparedStatement): void {
    try {
      this.attempt(() => statement.reset(true));
    } catch (error) {
      statement.finalize();

      throw error;
    }

    this.cache(sql, statement);
  }

  /** Nested calls become savepoints, so an inner failure leaves the outer transaction open. */
  transaction<A extends unknown[], T>(work: (...values: A) => T) {
    const runner =
      (begin: Begin) =>
      (...values: A): T => {
        const savepoint = this.depth > 0 ? `web_sqlite_${this.depth}` : undefined;

        this.exec(savepoint ? `SAVEPOINT ${savepoint}` : begin);
        this.depth += 1;

        try {
          const result = work(...values);

          this.exec(savepoint ? `RELEASE ${savepoint}` : 'COMMIT');

          return result;
        } catch (error) {
          this.exec(savepoint ? `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}` : 'ROLLBACK');

          throw error;
        } finally {
          this.depth -= 1;
        }
      };

    return Object.assign(runner('BEGIN'), {
      deferred: runner('BEGIN DEFERRED'),
      immediate: runner('BEGIN IMMEDIATE'),
      exclusive: runner('BEGIN EXCLUSIVE')
    });
  }

  serialize(): Uint8Array {
    return this.sqlite3.capi.sqlite3_js_db_export(this.handle);
  }

  close(): void {
    // The OO1 database finalizes all of its statements, including suspended cursors.
    this.idle.clear();
    this.handle.close();
  }

  /** Rethrow an engine failure in the Bun driver's shape: SQLite's message, `code` and `errno`. */
  private attempt<Result>(work: () => Result): Result {
    try {
      return work();
    } catch (error) {
      const { capi, SQLite3Error } = this.sqlite3;

      if (!(error instanceof SQLite3Error) || !error.resultCode) throw error;

      const errno = capi.sqlite3_extended_errcode(this.handle) || error.resultCode;

      throw Object.assign(new Error(capi.sqlite3_errmsg(this.handle), { cause: error }), {
        code: capi.sqlite3_js_rc_str(errno),
        errno
      });
    }
  }
}

class WebStatement {
  constructor(
    private readonly connection: WebSqlite,
    private readonly sql: string
  ) {}

  all(...values: SqliteBinding[]): SqliteRow[] {
    return Array.from(this.iterate(...values));
  }

  get(...values: SqliteBinding[]): SqliteRow | null {
    for (const row of this.iterate(...values)) return row;

    return null;
  }

  values(...values: SqliteBinding[]): Row[] {
    return Array.from(this.connection.steps(this.sql, values), (statement) => this.row(statement));
  }

  *iterate(...values: SqliteBinding[]): Generator<SqliteRow, void, unknown> {
    let names: string[] | undefined;

    for (const statement of this.connection.steps(this.sql, values)) {
      const columns = (names ??= statement.getColumnNames());

      yield Object.fromEntries(
        this.row(statement).map((value, index) => [columns[index], value] as const)
      );
    }
  }

  run(...values: SqliteBinding[]): { changes: number; lastInsertRowid: bigint } {
    const { capi } = this.connection.sqlite3;

    for (const _row of this.connection.steps(this.sql, values)) {
      // Finish writes with RETURNING without decoding or retaining the rows.
    }

    return {
      changes: capi.sqlite3_changes(this.connection.handle),
      lastInsertRowid: capi.sqlite3_last_insert_rowid(this.connection.handle)
    };
  }

  private row(statement: PreparedStatement): Row {
    const { capi } = this.connection.sqlite3;

    return Array.from({ length: statement.columnCount }, (_unused, column) => {
      if (capi.sqlite3_column_type(statement, column) === capi.SQLITE_INTEGER)
        return capi.sqlite3_column_int64(statement, column);

      const value = statement.get(column);

      return value instanceof ArrayBuffer || value instanceof Int8Array
        ? new Uint8Array(value)
        : value;
    });
  }
}
