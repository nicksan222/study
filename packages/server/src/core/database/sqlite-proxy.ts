import type { SqliteProxyExecutors } from 'drizzle-orm/sqlite-proxy';

import type { SqliteBinding, SqliteConnection, SqliteRow } from './sqlite-connection.ts';

type RowMode = 'array' | 'object';

type Row = SqliteBinding[] | SqliteRow;

/** Drizzle maps positional rows for typed queries and returns named columns for raw SQL. */
export class LocalSqliteProxy implements SqliteProxyExecutors<{ changes: number }> {
  constructor(private readonly sqlite: SqliteConnection) {}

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
