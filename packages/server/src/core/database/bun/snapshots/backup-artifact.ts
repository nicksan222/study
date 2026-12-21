/** The managed backup file format and the restore journal. */

import { CryptoHasher } from 'bun';
import { z } from 'zod';

import {
  backupDigestSchema,
  backupIdSchema,
  backupManifestSchema,
  restoreTokenSchema,
  MAX_BACKUP_BYTES
} from '#system/api';
import type { BackupManifest } from '#system/api';

import { boundedRead, durableWrite, exists, invalidBackup, join } from './backup-files.ts';

const magic = new TextEncoder().encode('STUDYBK1\n');

export const maxArtifact = MAX_BACKUP_BYTES + 16384;

export const digest = (bytes: Uint8Array) => new CryptoHasher('sha256').update(bytes).digest('hex');

/** The SHA-256 of a file, read in pieces so its size never bounds memory. */
export async function fileDigest(path: string): Promise<string> {
  const hasher = new CryptoHasher('sha256');

  for await (const piece of Bun.file(path).stream()) hasher.update(piece);

  return hasher.digest('hex');
}

const journalSchema = z.object({
  state: z.enum(['restart-required', 'applied', 'target-changed', 'activation-failed']),
  token: restoreTokenSchema,
  backupId: backupIdSchema,
  target: backupDigestSchema,
  restored: backupDigestSchema,
  sha256: backupDigestSchema
});

export type Journal = z.output<typeof journalSchema>;

export function encodeArtifact(manifest: BackupManifest, sqlite: Uint8Array): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(manifest));
  const result = new Uint8Array(magic.length + 4 + json.length + sqlite.length);

  result.set(magic);
  new DataView(result.buffer).setUint32(magic.length, json.length);
  result.set(json, magic.length + 4);
  result.set(sqlite, magic.length + 4 + json.length);

  return result;
}

export function decodeArtifact(bytes: Uint8Array): {
  manifest: BackupManifest;
  sqlite: Uint8Array;
} {
  if (
    bytes.length > maxArtifact ||
    bytes.length < magic.length + 4 ||
    !magic.every((byte, index) => bytes[index] === byte)
  )
    throw invalidBackup();

  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(magic.length);
  const start = magic.length + 4;

  if (size > 8192 || start + size >= bytes.length) throw invalidBackup();

  const manifest = backupManifestSchema.safeParse(
    parseJson(new TextDecoder().decode(bytes.subarray(start, start + size)))
  );

  if (!manifest.success) throw invalidBackup();

  const sqlite = bytes.subarray(start + size);

  if (sqlite.length !== manifest.data.bytes || digest(sqlite) !== manifest.data.sha256)
    throw invalidBackup();

  return { manifest: manifest.data, sqlite };
}

export async function writeJournal(root: string, value: Journal): Promise<void> {
  await durableWrite(join(root, 'restore.json'), JSON.stringify(journalSchema.parse(value)));
}

export async function readJournal(root: string): Promise<Journal | undefined> {
  const path = join(root, 'restore.json');

  if (!(await exists(path))) return undefined;

  const journal = journalSchema.safeParse(
    parseJson(new TextDecoder().decode(await boundedRead(path, 4096)))
  );

  if (!journal.success) throw invalidBackup();

  return journal.data;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw invalidBackup();
  }
}
