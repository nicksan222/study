import { z } from 'zod';

import { backupDigestSchema } from '#system/api';

/** Chunks are page-aligned for every SQLite page size, which is at most 64 KiB. */
export const CHUNK_BYTES = 1 << 20;

/** The remote stores page 1 in rollback-journal mode, whatever journal mode the local file uses. */
const FILE_FORMAT_OFFSETS = [18, 19] as const;

/**
 * Header fields a commit or rebuild rewrites without changing the content: the change counter,
 * the schema cookie, the version the in-header size is valid for and the SQLite version that
 * last wrote the file. Fixed values keep equal
 * content at equal bytes, so a pulled copy is not pushed back as a change. A remote copy is only
 * ever opened afresh, where these values carry no meaning.
 */
const COUNTER_OFFSETS = [24, 40, 92, 96] as const;

const manifestSchema = z
  .object({
    pageSize: z
      .number()
      .int()
      .min(512)
      .max(65536)
      .refine((size) => (size & (size - 1)) === 0),
    pageCount: z.number().int().min(1),
    chunks: z.array(backupDigestSchema)
  })
  .refine(
    ({ pageSize, pageCount, chunks }) =>
      chunks.length === Math.ceil((pageSize * pageCount) / CHUNK_BYTES)
  );

export type Manifest = z.infer<typeof manifestSchema>;

export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).toHex();
}

/** Rewrites chunk 0 into the remote format; other chunks are stored as they are. */
export function remoteChunk(
  index: number,
  bytes: Uint8Array<ArrayBuffer>
): Uint8Array<ArrayBuffer> {
  if (index === 0) {
    for (const offset of FILE_FORMAT_OFFSETS) bytes[offset] = 1;

    for (const offset of COUNTER_OFFSETS) bytes.set([0, 0, 0, 1], offset);
  }

  return bytes;
}

export function encodeManifest(manifest: Manifest): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(JSON.stringify(manifest));
}

/** The manifest stored as `bytes`, or `undefined` when they hold none. */
export function decodeManifest(bytes: Uint8Array): Manifest | undefined {
  try {
    return manifestSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return undefined;
  }
}

/** The length of chunk `index` in an image of `size` bytes. */
export function chunkLength(size: number, index: number): number {
  return Math.min(CHUNK_BYTES, size - index * CHUNK_BYTES);
}

export type SyncAction = 'push' | 'pull' | 'conflict' | 'nothing';

/**
 * What to do given the manifest both sides last agreed on, the remote head and the local image.
 * The remote has changed when it differs from `last`, and the local image when it differs from
 * `agreedLocal`: the image this device held at that agreement, which a start can rewrite without
 * any edit. When both have changed, the caller resolves it.
 */
export function decide(
  last: string | undefined,
  remote: string | undefined,
  local: string,
  agreedLocal: string | undefined = last
): SyncAction {
  if (remote === local) return 'nothing';

  // A remote that lost its copy takes this one back.
  if (remote === undefined) return 'push';

  const localChanged = local !== agreedLocal;

  if (remote === last) return localChanged ? 'push' : 'nothing';

  return localChanged ? 'conflict' : 'pull';
}
