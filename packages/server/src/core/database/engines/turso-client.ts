/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Opens a library file on the Turso sync client.                                     │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Opens the client so replication switches on once the library names a remote.           │
 * │ - Serves the client to Drizzle's async proxy with the row shapes Bun's driver returns.   │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Only the Turso engine imports this module; nothing else names the Turso client.          │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { connect } from '@tursodatabase/sync';
import type { SqliteProxyExecutors } from 'drizzle-orm/sqlite-proxy';

import type { Row, RowMode, SqliteBinding } from '../sqlite-runtime.ts';

type TursoClient = Awaited<ReturnType<typeof connect>>;

/** The remote database a library replicates with. */
export interface TursoRemote {
  readonly url: string;
  readonly token: string;
}

/**
 * The sync client asks for the remote whenever it is about to exchange changes. While `remote`
 * answers nothing it records local changes and never opens a network connection.
 */
export async function openTurso(
  path: string,
  remote: () => TursoRemote | undefined,
  request: (...request: Parameters<typeof fetch>) => Promise<Response>
): Promise<TursoClient> {
  const { connect } = await import('@tursodatabase/sync');
  const client = await connect({
    path,
    clientName: 'study',
    url: () => remote()?.url ?? null,
    authToken: async () => remote()?.token ?? '',
    fetch: Object.assign(request, { preconnect: fetch.preconnect })
  });

  client.defaultSafeIntegers(true);

  return client;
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
