import * as featureErrors from '../errors.ts';
import { runTursoPipeline } from './turso-database.ts';
import type { TursoRemote, TursoStatement } from './turso-database.ts';

/**
 * Bytes per chunk, one chunk per pipeline request. As base64 inside the JSON body a chunk is
 * about 683 KiB, under the common 1 MiB request limit of HTTP proxies, while a 64 MiB library
 * still needs only 128 requests.
 */
const CHUNK_BYTES = 512 * 1024;

const schema: TursoStatement[] = [
  {
    sql: `CREATE TABLE IF NOT EXISTS study_snapshot (
      id INTEGER PRIMARY KEY CHECK (id = 1), revision TEXT NOT NULL, bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL, chunks INTEGER NOT NULL, created_at_ms INTEGER NOT NULL)`
  },
  {
    sql: `CREATE TABLE IF NOT EXISTS study_snapshot_chunk (
      revision TEXT NOT NULL, position INTEGER NOT NULL, data BLOB NOT NULL,
      PRIMARY KEY (revision, position))`
  }
];

// The pointer moves only when every chunk of the revision is stored.
const switchCurrent = `INSERT INTO study_snapshot (id, revision, bytes, sha256, chunks, created_at_ms)
  SELECT 1, ?1, ?2, ?3, ?4, ?5
  WHERE (SELECT count(*) FROM study_snapshot_chunk WHERE revision = ?1) = ?4
  ON CONFLICT (id) DO UPDATE SET revision = excluded.revision, bytes = excluded.bytes,
    sha256 = excluded.sha256, chunks = excluded.chunks, created_at_ms = excluded.created_at_ms`;

// Never touches the current revision, so it only removes replaced or abandoned uploads.
const removeStale = `DELETE FROM study_snapshot_chunk
  WHERE revision IS NOT (SELECT revision FROM study_snapshot WHERE id = 1)`;

const text = (value: string) => ({ type: 'text', value }) as const;

const integer = (value: number) => ({ type: 'integer', value: String(value) }) as const;

/**
 * Uploads a library image as a new revision of chunks, then points `study_snapshot` at it and
 * removes older chunks. Each step is one atomic statement on the remote, so an upload that
 * stops anywhere leaves the previous complete revision current.
 */
export async function uploadTursoSnapshot(
  remote: TursoRemote,
  image: Uint8Array<ArrayBuffer>,
  createdAtMs: number
) {
  const revision = crypto.randomUUID();
  const sha256 = new Uint8Array(await crypto.subtle.digest('SHA-256', image)).toHex();
  const chunks = Math.max(1, Math.ceil(image.length / CHUNK_BYTES));

  await runTursoPipeline(remote, schema);

  for (let position = 0; position < chunks; position++) {
    const data = image.subarray(position * CHUNK_BYTES, (position + 1) * CHUNK_BYTES);

    await runTursoPipeline(remote, [
      {
        sql: 'INSERT INTO study_snapshot_chunk (revision, position, data) VALUES (?, ?, ?)',
        args: [text(revision), integer(position), { type: 'blob', base64: data.toBase64() }]
      }
    ]);
  }

  const [switched] = await runTursoPipeline(remote, [
    {
      sql: switchCurrent,
      args: [
        text(revision),
        integer(image.length),
        text(sha256),
        integer(chunks),
        integer(createdAtMs)
      ]
    },
    { sql: removeStale }
  ]);

  // Another upload replaced this revision's chunks first; its own snapshot stays current.
  if (switched !== 1)
    throw featureErrors.temporarilyUnavailable('Turso snapshot changed during the upload');

  return { revision, uploadedAtMs: createdAtMs };
}
