type HranaValue =
  | { type: 'null' }
  | { type: 'integer' | 'text'; value: string }
  | { type: 'float'; value: number }
  | { type: 'blob'; base64: string };

type HranaRequest =
  | { type: 'execute'; stmt: { sql: string; args?: HranaValue[] } }
  | { type: 'close' };

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'POST'
};

const argument = (value: HranaValue) => {
  if (value.type === 'blob') return Uint8Array.fromBase64(value.base64);

  if (value.type === 'integer') return BigInt(value.value);

  return value.type === 'null' ? null : value.value;
};

const encoded = (value: unknown): HranaValue => {
  if (value instanceof Uint8Array)
    return { type: 'blob', base64: value.toBase64({ omitPadding: true }) };

  if (typeof value === 'bigint') return { type: 'integer', value: String(value) };

  return value === null ? { type: 'null' } : { type: 'text', value: String(value) };
};

/**
 * A Turso database for tests: its HTTP pipeline runs each statement on an in-memory SQLite
 * database, so uploads land in real tables. It accepts one token and answers CORS preflights.
 * Pipeline requests from `failFrom` on answer 503, like a connection lost mid-upload.
 */
export async function createFakeTurso(token: string) {
  // Loaded on call: this barrel also serves browser tests, where the Bun database module cannot load.
  const { openSqlite } = await import('../../../src/core/database/sqlite-runtime.ts');
  const db = await openSqlite(':memory:');
  let pipelines = 0;
  let failing = Infinity;

  const execute = ({ sql, args = [] }: { sql: string; args?: HranaValue[] }) => {
    try {
      const statement = db.query(sql);
      const values = args.map(argument);

      if (statement.columnNames.length)
        return {
          type: 'ok',
          response: {
            type: 'execute',
            result: { rows: statement.values(...values).map((row) => row.map(encoded)) }
          }
        };

      return {
        type: 'ok',
        response: {
          type: 'execute',
          result: { affected_row_count: Number(statement.run(...values).changes) }
        }
      };
    } catch (error) {
      return { type: 'error', error: { message: String(error) } };
    }
  };

  const respond = (request: HranaRequest) =>
    request.type === 'close' ? { type: 'ok', response: { type: 'close' } } : execute(request.stmt);

  return {
    get pipelines() {
      return pipelines;
    },
    failFrom(pipeline: number) {
      failing = pipeline;
    },
    /** Changes the remote directly, as another device or a damaged database would. */
    run(sql: string) {
      db.run(sql);
    },
    async handle(request: Request): Promise<Response> {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

      if (request.headers.get('authorization') !== `Bearer ${token}`)
        return new Response(null, { status: 401, headers: cors });

      if (++pipelines >= failing) return new Response(null, { status: 503, headers: cors });

      const { requests } = (await request.json()) as { requests: HranaRequest[] };

      return Response.json({ baton: null, results: requests.map(respond) }, { headers: cors });
    },
    /** The current snapshot reassembled from its ordered chunks, or undefined before any upload. */
    snapshot() {
      if (!db.query("SELECT 1 FROM sqlite_master WHERE name = 'study_snapshot'").get()) return;

      const current = db
        .query('SELECT revision, bytes, sha256, chunks FROM study_snapshot WHERE id = 1')
        .get() as { revision: string; bytes: bigint; sha256: string; chunks: bigint } | null;

      if (!current) return;

      const parts = db
        .query('SELECT data FROM study_snapshot_chunk WHERE revision = ? ORDER BY position')
        .values(current.revision)
        .map(([data]) => data as Uint8Array);
      const image = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));

      parts.reduce((offset, part) => (image.set(part, offset), offset + part.length), 0);

      return {
        ...current,
        image,
        storedChunks: db.query('SELECT revision FROM study_snapshot_chunk').values().length
      };
    },
    close: () => db.close()
  };
}
