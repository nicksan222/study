import { expect, test } from 'vite-plus/test';

import { backupManifestSchema, backupScopeSchema } from '../../system/entities/backup.entity.ts';
import { decodeArtifact, digest, encodeArtifact } from './backup-artifact.ts';

test('decodes an offset view and rejects a changed payload even when its length matches', () => {
  const sqlite = Uint8Array.of(1, 2, 3, 4);
  const manifest = backupManifestSchema.parse({
    format: 'study-managed-backup',
    version: 2,
    id: crypto.randomUUID(),
    createdAtMs: 42,
    schema: '0'.repeat(64),
    sha256: digest(sqlite),
    bytes: sqlite.length,
    scope: Object.fromEntries(Object.keys(backupScopeSchema.shape).map((field) => [field, 0])),
    credentials: 'excluded',
    nativeWork: 'preserved'
  });
  const encoded = encodeArtifact(manifest, sqlite);
  const buffer = new Uint8Array(encoded.length + 2);

  buffer.set(encoded, 2);
  const offsetView = buffer.subarray(2);

  expect(decodeArtifact(offsetView)).toEqual({ manifest, sqlite });
  offsetView[offsetView.length - 1] = 5;
  expect(() => decodeArtifact(offsetView)).toThrow('Invalid or incompatible backup');
  expect(() => decodeArtifact(encoded.subarray(0, -1))).toThrow('Invalid or incompatible backup');
});
