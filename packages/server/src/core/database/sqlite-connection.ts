/** Positional parameters and column values shared by the Bun and WebAssembly drivers. */
export type SqliteBinding = string | number | bigint | boolean | Uint8Array | null;

export type SqliteRow = Record<string, SqliteBinding | undefined>;

interface SqliteStatement {
  all(...values: SqliteBinding[]): SqliteRow[];
  get(...values: SqliteBinding[]): SqliteRow | null;
  iterate(...values: SqliteBinding[]): IterableIterator<SqliteRow>;
  values(...values: SqliteBinding[]): SqliteBinding[][];
  run(...values: SqliteBinding[]): { changes: number; lastInsertRowid: number | bigint };
}

/** The synchronous operations used by Db and Drizzle's Bun SQLite session. */
export interface SqliteConnection {
  exec(sql: string): void;
  query(sql: string): SqliteStatement;
  prepare(sql: string): SqliteStatement;
  serialize(): Uint8Array;
  close(throwOnError?: boolean): void;
  transaction<A extends unknown[], T>(
    work: (...values: A) => T
  ): {
    (...values: A): T;
    deferred: (...values: A) => T;
    immediate: (...values: A) => T;
    exclusive: (...values: A) => T;
  };
}
