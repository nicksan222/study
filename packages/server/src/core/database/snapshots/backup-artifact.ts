/** The managed backup file format, the same on every host. */

import { backupManifestSchema, MAX_BACKUP_BYTES } from '#system/api';
import type { BackupManifest } from '#system/api';

import { invalidBackup } from './snapshot-store.ts';

const magic = new TextEncoder().encode('STUDYBK1\n');

export const maxArtifact = MAX_BACKUP_BYTES + 16384;

/** The runtime's own SHA-256, for whole files; `sha256` from `#core/crypto` is incremental. */
export async function digest(bytes: Uint8Array): Promise<string> {
  return new Uint8Array(
    await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  ).toHex();
}

export function encodeArtifact(manifest: BackupManifest, sqlite: Uint8Array): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(manifest));
  const result = new Uint8Array(magic.length + 4 + json.length + sqlite.length);

  result.set(magic);
  new DataView(result.buffer).setUint32(magic.length, json.length);
  result.set(json, magic.length + 4);
  result.set(sqlite, magic.length + 4 + json.length);

  return result;
}

export async function decodeArtifact(bytes: Uint8Array): Promise<{
  manifest: BackupManifest;
  sqlite: Uint8Array;
}> {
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
    parseBackupJson(bytes.subarray(start, start + size))
  );

  if (!manifest.success) throw invalidBackup();

  const sqlite = bytes.subarray(start + size);

  if (sqlite.length !== manifest.data.bytes || (await digest(sqlite)) !== manifest.data.sha256)
    throw invalidBackup();

  return { manifest: manifest.data, sqlite };
}

export function parseBackupJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw invalidBackup();
  }
}
