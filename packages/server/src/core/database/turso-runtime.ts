/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Opens a library file on the Turso sync engine.                                     │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Opens the sync engine offline; it reaches a remote only while exchanging with one.    │
 * │ - Serves the client to Drizzle's async proxy with the row shapes Bun's driver returns.  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { connect } from '@tursodatabase/sync';
import type { SqliteProxyExecutors } from 'drizzle-orm/sqlite-proxy';

import type { Replica, SyncRemote } from './sqlite-driver.ts';
import type { Row, RowMode, SqliteBinding } from './sqlite-runtime.ts';

type TursoClient = Awaited<ReturnType<typeof connect>>;

/**
 * The sync engine and its replica. The engine reads the remote only when it pushes or pulls,
 * so until the first exchange it records local changes without opening a network connection.
 */
export async function openTurso(path: string): Promise<{ client: TursoClient; replica: Replica }> {
  const { connect } = await import('@tursodatabase/sync');
  let remote: SyncRemote | undefined;
  const client = await connect({
    path,
    clientName: 'study',
    url: () => remote?.url ?? null,
    authToken: async () => remote?.token ?? ''
  });

  client.defaultSafeIntegers(true);

  return {
    client,
    replica: {
      async exchange(next) {
        remote = next;
        await client.push();
        const pulled = await client.pull();

        await client.checkpoint();

        return pulled;
      }
    }
  };
}

/** Turso reads blobs as Node buffers; return the plain bytes Bun returns. */
function plain(row: Row): Row {
  const value = <T>(cell: T): T => (cell instanceof Uint8Array ? new Uint8Array(cell) : cell) as T;

  return Array.isArray(row)
    ? row.map(value)
    : Object.fromEntries(Object.entries(row).map(([key, cell]) => [key, value(cell)]));
}

/** Turso binds integers rather than booleans. */
function integers(params: SqliteBinding[]) {
  return params.map((value) => (typeof value === 'boolean' ? Number(value) : value));
}

/** The Turso counterpart of `LocalSqliteProxy`, with the same row shapes. */
export class TursoSqliteProxy implements SqliteProxyExecutors<{ changes: number }> {
  constructor(private readonly client: TursoClient) {}

  private async query<T>(sql: string, mode: RowMode, use: (statement: any) => Promise<T>) {
    const statement = await this.client.prepare(sql);

    try {
      return await use(statement.raw(mode === 'array'));
    } finally {
      statement.close();
    }
  }

  async run(sql: string, params: SqliteBinding[]) {
    const { changes } = await this.query<{ changes: number | bigint }>(sql, 'object', (statement) =>
      statement.run(...integers(params))
    );

    return { changes: Number(changes) };
  }

  /** Drizzle's executor contract types rows per call; this returns what it asks for. */
  async all(sql: string, params: SqliteBinding[], mode: RowMode = 'array'): Promise<any[]> {
    const rows = await this.query<Row[]>(sql, mode, (statement) =>
      statement.all(...integers(params))
    );

    return rows.map(plain);
  }

  async get(sql: string, params: SqliteBinding[], mode: RowMode = 'array'): Promise<any> {
    return (await this.all(sql, params, mode))[0];
  }
}
