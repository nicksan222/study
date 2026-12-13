import { Injectable } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import { removeDatabase, temporaryDatabase } from '#test/database-files';

import { StudyError } from '../../api/errors.ts';
import { backupScopeSchema } from '../../system/entities/backup.entity.ts';
import type { BackupScope } from '../../system/entities/backup.entity.ts';
import { Clock } from '../clock/clock.service.ts';
import { DatabaseConnection } from '../database/database-connection.service.ts';
import type { Transaction } from '../database/database.service.ts';
import { eq, projects, sql } from '../database/index.ts';
import { LiveDatabase } from '../database/live-database.ts';
import { Turso } from '../database/turso.ts';
import { decodeArtifact, encodeArtifact } from './backup-artifact.ts';
import { BackupParticipant } from './backup-participant.decorator.ts';
import { BackupSnapshotsRepository } from './backup-snapshots.repository.ts';
import { withSnapshot } from './backup-snapshots.store.ts';
import { BackupsService } from './backups.service.ts';
import { activatePendingRestore } from './restore-activation.ts';

const emptyScope = Object.fromEntries(
  Object.keys(backupScopeSchema.shape).map((key) => [key, 0])
) as BackupScope;

@BackupParticipant()
@Injectable()
class ScopeOwner {
  backupScope(_tx: Transaction): BackupScope {
    return emptyScope;
  }

  backupRestoreBlocked(_scope: BackupScope): boolean {
    return false;
  }
}

@BackupParticipant()
@Injectable()
class Content {
  accept = true;
  sanitized = 0;
  duringValidation?: () => void;

  validateBackup(_tx: Transaction): boolean {
    this.duringValidation?.();

    return this.accept;
  }

  sanitizeBackup(_tx: Transaction): void {
    this.sanitized += 1;
  }
}

async function open(path: string) {
  const db = await LiveDatabase.open(path, new Turso());
  const module = await Test.createTestingModule({
    imports: [DiscoveryModule],
    providers: [
      { provide: DatabaseConnection, useValue: { db } },
      Clock,
      ScopeOwner,
      Content,
      BackupSnapshotsRepository,
      BackupsService
    ]
  }).compile();

  module.useLogger(false);
  await module.init();

  return {
    db,
    module,
    snapshots: module.get(BackupSnapshotsRepository),
    backups: module.get(BackupsService),
    content: module.get(Content)
  };
}

describe('BackupsService', () => {
  let path: string;
  let app: Awaited<ReturnType<typeof open>>;

  beforeEach(async () => {
    path = temporaryDatabase();
    app = await open(path);
  });

  afterEach(async () => {
    await app.module.close();
    await app.db.close();
    await removeDatabase(path);
  });

  it('creates, lists, exports and imports a sanitized backup', async () => {
    const manifest = await app.backups.create();

    expect(app.content.sanitized).toBe(1);
    expect(manifest).toMatchObject({ scope: emptyScope, credentials: 'excluded' });
    expect((await app.backups.list()).map(({ id }) => id)).toEqual([manifest.id]);

    const imported = await app.backups.import(await app.backups.read(manifest.id));

    expect(imported.id).not.toBe(manifest.id);
    expect(await app.backups.list()).toHaveLength(2);

    await app.backups.delete(imported.id);
    expect(await app.backups.list()).toHaveLength(1);
  });

  it('keeps deleted IDs reserved without exporting the replication log or deleted text', async () => {
    const name = 'private-' + crypto.randomUUID();
    const row = await app.db.transaction((tx) =>
      tx.orm.insert(projects).values({ name, created_at: 1n, updated_at: 1n }).returning().get()
    );

    await app.db.transaction((tx) => tx.orm.delete(projects).where(eq(projects.id, row.id)).run());
    const manifest = await app.backups.create();
    const artifact = decodeArtifact(Uint8Array.fromBase64(await app.backups.read(manifest.id)));

    expect(new TextDecoder().decode(artifact.sqlite)).not.toContain(name);
    const snapshot = path + '.backups/check.sqlite';

    await Bun.write(snapshot, artifact.sqlite);
    await withSnapshot(snapshot, (db) => {
      expect(db.orm.all(sql`SELECT name FROM sqlite_schema WHERE name LIKE '%turso%'`)).toEqual([]);
      expect(db.orm.get(sql`SELECT seq FROM sqlite_sequence WHERE name='projects'`)).toEqual({
        seq: row.id
      });
    });
  });

  it('exports the original artifact bytes if the file changes during validation', async () => {
    const manifest = await app.backups.create();
    const artifactPath = `${path}.backups/${manifest.id}.studybackup`;
    const canonical = await Bun.file(artifactPath).bytes();
    const sizeOffset = 'STUDYBK1\n'.length;
    const manifestSize = new DataView(canonical.buffer, canonical.byteOffset).getUint32(sizeOffset);
    const manifestEnd = sizeOffset + 4 + manifestSize;
    const original = new Uint8Array(canonical.length + 1);

    // Trailing JSON whitespace is valid and must survive export byte for byte.
    original.set(canonical.subarray(0, manifestEnd));
    original[manifestEnd] = 0x20;
    original.set(canonical.subarray(manifestEnd), manifestEnd + 1);
    new DataView(original.buffer).setUint32(sizeOffset, manifestSize + 1);
    await Bun.write(artifactPath, original);

    app.content.duringValidation = () => {
      const replacement = Bun.spawnSync([
        process.execPath,
        '--eval',
        'await Bun.write(process.argv[1], "replacement")',
        artifactPath
      ]);

      expect(replacement.exitCode).toBe(0);
    };

    expect(await app.backups.read(manifest.id)).toBe(original.toBase64());
    expect(await Bun.file(artifactPath).text()).toBe('replacement');
  });

  it('lists schema-incompatible files for deletion alongside usable backups', async () => {
    const current = await app.backups.create();
    const other = await app.backups.create();
    const file = Bun.file(`${app.backups.root}/${other.id}.studybackup`);
    const { manifest, sqlite } = decodeArtifact(await file.bytes());

    await Bun.write(file, encodeArtifact({ ...manifest, schema: '0'.repeat(64) }, sqlite));

    expect(await app.backups.list()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: current.id, schemaCompatible: true }),
        expect.objectContaining({ id: other.id, schemaCompatible: false })
      ])
    );
    await expect(app.backups.previewRestore(other.id)).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    await app.backups.delete(other.id);
    expect((await app.backups.list()).map(({ id }) => id)).toEqual([current.id]);
  });

  it('rejects a snapshot a participant does not accept and a corrupt import', async () => {
    const manifest = await app.backups.create();

    app.content.accept = false;
    await expect(app.backups.previewRestore(manifest.id)).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    await expect(app.backups.import('AAAA')).rejects.toBeInstanceOf(StudyError);
  });

  it('refuses staged bytes changed after acceptance and preserves the current database', async () => {
    const current = await app.snapshots.contentIdentity();
    const manifest = await app.backups.create();
    const preview = await app.backups.previewRestore(manifest.id);

    await app.backups.accept({
      token: preview.token,
      backupId: manifest.id,
      target: preview.target,
      sha256: manifest.sha256,
      acknowledgeReplacement: true
    });
    await app.module.close();
    await app.db.close();
    await Bun.write(path + '.backups/restore.sqlite', 'damaged snapshot');
    await activatePendingRestore(path, new Turso());
    app = await open(path);

    expect(await app.backups.status()).toMatchObject({
      state: 'activation-failed',
      backupId: manifest.id,
      recoveryCopy: false
    });
    expect(await app.snapshots.contentIdentity()).toBe(current);
  });

  it('accepts a previewed restore and applies it before the next open', async () => {
    await app.db.transaction((tx) =>
      tx.orm.insert(projects).values({ name: 'Backed up', created_at: 1n, updated_at: 1n }).run()
    );
    const manifest = await app.backups.create();

    await app.db.transaction((tx) =>
      tx.orm
        .insert(projects)
        .values({ name: 'Created after backup', created_at: 2n, updated_at: 2n })
        .run()
    );
    const preRestoreIdentity = await app.snapshots.contentIdentity();
    const preview = await app.backups.previewRestore(manifest.id);
    const input = {
      token: preview.token,
      backupId: manifest.id,
      target: preview.target,
      sha256: manifest.sha256,
      acknowledgeReplacement: true as const
    };

    expect(preview.target).toBe(preRestoreIdentity);
    expect(await app.backups.accept(input)).toMatchObject({ state: 'restart-required' });
    expect(await app.backups.accept(input)).toMatchObject({ state: 'restart-required' });
    await expect(app.backups.create()).rejects.toMatchObject({ kind: 'invalid_input' });

    await app.module.close();
    await app.db.close();
    await activatePendingRestore(path, new Turso());

    for (const suffix of ['-info', '-changes', '-wal', '-wal-revert'])
      expect(await Bun.file(path + suffix).exists()).toBe(false);

    app = await open(path);

    expect(await app.backups.status()).toEqual({
      state: 'applied',
      backupId: manifest.id,
      recoveryCopy: true
    });
    expect(
      await app.db.transaction((tx) => tx.orm.select({ name: projects.name }).from(projects).all())
    ).toEqual([{ name: 'Backed up' }]);
    await withSnapshot(path + '.backups/recovery.sqlite', (recovery) => {
      expect(recovery.contentIdentity()).toBe(preRestoreIdentity);
    });

    await app.backups.discardRecovery();
    expect(await app.backups.status()).toMatchObject({ state: 'idle', recoveryCopy: false });
  });
});
