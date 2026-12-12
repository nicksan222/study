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
 * │ Opens `:memory:` or a file in the origin private file system, through the pool of        │
 * │ sync access handles a dedicated worker can hold. A web bundle supplies `openWebSqlite`   │
 * │ as the runtime's `openSqlite`, so the specs beside it, not the type checker, hold both   │
 * │ engines to one behavior.                                                                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import type {
  Database,
  PreparedStatement,
  SAHPoolUtil,
  Sqlite3Static
} from '@sqlite.org/sqlite-wasm';

type Row = unknown[];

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

class WebSqlite {
  private readonly statements = new Map<string, WebStatement>();
  private depth = 0;

  constructor(
    readonly sqlite3: Sqlite3Static,
    readonly handle: Database
  ) {}

  exec(sql: string): void {
    this.attempt(() => this.handle.exec(sql));
  }

  /** Statements stay prepared for the life of the connection, as Drizzle expects of `query`. */
  query(sql: string): WebStatement {
    let statement = this.statements.get(sql);

    if (!statement) {
      statement = new WebStatement(
        this,
        this.attempt(() => this.handle.prepare(sql))
      );
      this.statements.set(sql, statement);
    }

    return statement;
  }

  prepare(sql: string): WebStatement {
    return this.query(sql);
  }

  /** Nested calls become savepoints, so an inner failure leaves the outer transaction open. */
  transaction<A extends any[], T>(
    work: (...values: A) => T
  ): {
    (...values: A): T;
    deferred: (...values: A) => T;
    immediate: (...values: A) => T;
    exclusive: (...values: A) => T;
  } {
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
    for (const statement of this.statements.values()) statement.finalize();

    this.statements.clear();
    this.handle.close();
  }

  /** Rethrow an engine failure in the Bun driver's shape: SQLite's message, `code` and `errno`. */
  attempt<Result>(work: () => Result): Result {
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
    private readonly statement: PreparedStatement
  ) {}

  all(...values: unknown[]): Record<string, unknown>[] {
    const names = this.statement.getColumnNames();

    return this.rows(values).map((row) =>
      Object.fromEntries(row.map((value, index) => [names[index], value]))
    );
  }

  get(...values: unknown[]): Record<string, unknown> | null {
    return this.all(...values)[0] ?? null;
  }

  values(...values: unknown[]): Row[] {
    return this.rows(values);
  }

  iterate(...values: unknown[]): IterableIterator<Record<string, unknown>> {
    return this.all(...values).values();
  }

  run(...values: unknown[]): { changes: number; lastInsertRowid: bigint } {
    const { capi } = this.connection.sqlite3;

    this.rows(values);

    return {
      changes: capi.sqlite3_changes(this.connection.handle),
      lastInsertRowid: capi.sqlite3_last_insert_rowid(this.connection.handle)
    };
  }

  finalize(): void {
    this.statement.finalize();
  }

  private rows(values: unknown[]): Row[] {
    const { capi } = this.connection.sqlite3;
    const statement = this.statement;

    return this.connection.attempt(() => {
      const rows: Row[] = [];

      try {
        if (values.length > 0)
          statement.bind(
            values.map((value) => (typeof value === 'boolean' ? Number(value) : value)) as never
          );

        while (statement.step())
          rows.push(
            Array.from({ length: statement.columnCount }, (_unused, column) =>
              capi.sqlite3_column_type(statement, column) === capi.SQLITE_INTEGER
                ? capi.sqlite3_column_int64(statement, column)
                : statement.get(column)
            )
          );

        return rows;
      } finally {
        statement.reset(true);
      }
    });
  }
}
