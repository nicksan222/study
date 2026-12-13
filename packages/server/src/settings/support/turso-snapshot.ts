import { z } from 'zod';

import { MAX_BACKUP_BYTES } from '../../system/entities/backup.entity.ts';
import type { TursoUpload } from '../entities/storage-settings.entity.ts';
import * as featureErrors from '../errors.ts';
import { queryTurso, runTursoPipeline } from './turso-database.ts';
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

// The pointer moves only when every chunk of the revision is stored and the current revision
// is still the one read before the upload began (?6, null when there was none).
const switchCurrent = `INSERT INTO study_snapshot (id, revision, bytes, sha256, chunks, created_at_ms)
  SELECT 1, ?1, ?2, ?3, ?4, ?5
  WHERE (SELECT count(*) FROM study_snapshot_chunk WHERE revision = ?1) = ?4
    AND (SELECT revision FROM study_snapshot WHERE id = 1) IS ?6
  ON CONFLICT (id) DO UPDATE SET revision = excluded.revision, bytes = excluded.bytes,
    sha256 = excluded.sha256, chunks = excluded.chunks, created_at_ms = excluded.created_at_ms`;

// Never touches the current revision, so it only removes replaced or abandoned uploads.
const removeStale = `DELETE FROM study_snapshot_chunk
  WHERE revision IS NOT (SELECT revision FROM study_snapshot WHERE id = 1)`;

const text = (value: string) => ({ type: 'text', value }) as const;

const integer = (value: number) => ({ type: 'integer', value: String(value) }) as const;

const sha256Hex = async (image: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', image)).toHex();

// Hrana encodes integers as decimal strings.
const textValue = z
  .object({ type: z.literal('text'), value: z.string() })
  .transform((v) => v.value);

const integerValue = z
  .object({ type: z.literal('integer'), value: z.string() })
  .transform((v) => Number(v.value))
  .pipe(z.int().nonnegative());

// Servers send base64 without padding; the decoder accepts it with or without.
const blobValue = z.object({ type: z.literal('blob'), base64: z.string() }).transform((v, ctx) => {
  try {
    return Uint8Array.fromBase64(v.base64);
  } catch {
    ctx.addIssue({ code: 'custom', message: 'Invalid base64' });

    return z.NEVER;
  }
});

const snapshotRow = z.tuple([textValue, integerValue, textValue, integerValue, integerValue]);

const damaged = () => featureErrors.invalidInput('The uploaded library is damaged');

/** The current snapshot's revision, or null when no upload has completed. */
async function currentRevision(remote: TursoRemote) {
  const [row] = await queryTurso(remote, {
    sql: 'SELECT revision FROM study_snapshot WHERE id = 1'
  });

  if (!row) return null;

  const revision = textValue.safeParse(row[0]).data;

  if (revision === undefined) throw damaged();

  return revision;
}

type UploadOptions = {
  seen: (string | undefined)[];
  overwrite?: boolean;
  publishing: (upload: TursoUpload, replaced: string | null) => void;
};

/**
 * Uploads a library image as a new revision of chunks, then points `study_snapshot` at it and
 * removes older chunks. Each step is one atomic statement on the remote, so an upload that
 * stops anywhere leaves the previous complete revision current.
 *
 * A current revision outside `seen`, the revisions this device knows as its own, fails as a
 * conflict before any chunk is sent, unless `overwrite` confirms replacing it. Either way the
 * pointer moves only from the revision read here, so an upload that completes meanwhile stays
 * current. `publishing` runs just before the pointer moves, with the upload and the revision it
 * replaces, so a reply lost after the move can still be recognised.
 */
export async function uploadTursoSnapshot(
  remote: TursoRemote,
  image: Uint8Array<ArrayBuffer>,
  createdAtMs: number,
  { seen, overwrite = false, publishing }: UploadOptions
): Promise<TursoUpload> {
  const revision = crypto.randomUUID();
  const sha256 = await sha256Hex(image);
  const chunks = Math.max(1, Math.ceil(image.length / CHUNK_BYTES));

  await runTursoPipeline(remote, schema);
  const expected = await currentRevision(remote);

  if (expected !== null && !seen.includes(expected) && !overwrite)
    throw featureErrors.tursoUploadConflict();

  for (let position = 0; position < chunks; position++) {
    const data = image.subarray(position * CHUNK_BYTES, (position + 1) * CHUNK_BYTES);

    await runTursoPipeline(remote, [
      {
        sql: 'INSERT INTO study_snapshot_chunk (revision, position, data) VALUES (?, ?, ?)',
        args: [text(revision), integer(position), { type: 'blob', base64: data.toBase64() }]
      }
    ]);
  }

  const upload = { revision, uploadedAtMs: createdAtMs };

  publishing(upload, expected);
  const [switched] = await runTursoPipeline(remote, [
    {
      sql: switchCurrent,
      args: [
        text(revision),
        integer(image.length),
        text(sha256),
        integer(chunks),
        integer(createdAtMs),
        expected === null ? { type: 'null' } : text(expected)
      ]
    },
    { sql: removeStale }
  ]);

  // Another upload completed first, moving the pointer or removing this revision's chunks; its
  // snapshot stays current, and a retry reads it as a conflict.
  if (switched !== 1)
    throw featureErrors.temporarilyUnavailable('Turso snapshot changed during the upload');

  return upload;
}

/** The current snapshot's row still in Hrana's encoding, or none when no upload has completed. */
async function storedSnapshot(remote: TursoRemote, timeoutMs?: number) {
  const [[tables] = []] = await queryTurso(
    remote,
    { sql: "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'study_snapshot'" },
    timeoutMs
  );
  const [row] =
    integerValue.safeParse(tables).data === 1
      ? await queryTurso(remote, {
          sql: 'SELECT revision, bytes, sha256, chunks, created_at_ms FROM study_snapshot WHERE id = 1'
        })
      : [];

  return row;
}

/**
 * Whether the database holds a completed upload. Its first query also proves the credentials,
 * failing as `auth` or `transient` like any other request.
 */
export async function holdsTursoSnapshot(remote: TursoRemote): Promise<boolean> {
  return (await storedSnapshot(remote, 10_000)) !== undefined;
}

/** The current snapshot's row; `not_found` when no upload has completed. */
async function currentSnapshot(remote: TursoRemote) {
  const row = await storedSnapshot(remote);

  if (!row) throw featureErrors.notFound('No library has been uploaded to this Turso database');

  const parsed = snapshotRow.safeParse(row);

  if (!parsed.success) throw damaged();

  const [revision, bytes, sha256, chunks, createdAtMs] = parsed.data;

  if (bytes > MAX_BACKUP_BYTES)
    throw featureErrors.invalidInput('The uploaded library is too large');

  return { revision, bytes, sha256, chunks, createdAtMs };
}

/**
 * Downloads the current revision chunk by chunk and verifies its length, chunk count and
 * checksum. A revision's chunks never change, so a mismatch is damage (`invalid_input`), while
 * a missing chunk means a newer upload replaced the revision mid-download (`transient`).
 */
export async function downloadTursoSnapshot(remote: TursoRemote) {
  const snapshot = await currentSnapshot(remote);
  const image = new Uint8Array(snapshot.bytes);
  let length = 0;

  for (let position = 0; position < snapshot.chunks; position++) {
    const [row] = await queryTurso(remote, {
      sql: 'SELECT data FROM study_snapshot_chunk WHERE revision = ? AND position = ?',
      args: [text(snapshot.revision), integer(position)]
    });

    if (!row)
      throw featureErrors.temporarilyUnavailable('Turso snapshot changed during the download');

    const data = blobValue.safeParse(row[0]).data;

    if (!data || length + data.length > image.length) throw damaged();

    image.set(data, length);
    length += data.length;
  }

  if (length !== image.length || (await sha256Hex(image)) !== snapshot.sha256) throw damaged();

  return { image, upload: { revision: snapshot.revision, uploadedAtMs: snapshot.createdAtMs } };
}
