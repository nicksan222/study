import { Injectable } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import { removeDatabase, temporaryDatabase } from '#test/database-files';

import { StudyError } from '../../api/errors.ts';
import { backupScopeSchema } from '../../system/entities/backup.entity.ts';
import type { BackupScope } from '../../system/entities/backup.entity.ts';
import { Clock } from '../clock/clock.service.ts';
import { DatabaseConnection } from '../database/database-connection.service.ts';
import type { Transaction } from '../database/database.service.ts';
import { Db, projects } from '../database/index.ts';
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

  sanitizeBackup(tx: Transaction): void {
    this.sanitized += 1;
    tx.orm.delete(projects).where(eq(projects.name, 'Credential')).run();
  }
}

async function open(path: string) {
  const db = await Db.open(path);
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

  return { db, module, backups: module.get(BackupsService), content: module.get(Content) };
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
    app.db.close();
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

  it('exports the live database as one sanitized SQLite file, beside no backup folder', async () => {
    app.db.orm
      .insert(projects)
      .values([
        { name: 'Exported', created_at: 1n, updated_at: 1n },
        { name: 'Credential', created_at: 1n, updated_at: 1n }
      ])
      .run();
    // The rows are committed to the write-ahead log, not yet to the database file.
    expect(Bun.file(`${path}-wal`).size).toBeGreaterThan(0);

    const bytes = await app.backups.export();
    const copy = await Db.deserialize(bytes);

    expect(new TextDecoder().decode(bytes.subarray(0, 16))).toBe('SQLite format 3\0');
    // Rollback-journal format: the file opens on its own, with no log beside it.
    expect([bytes[18], bytes[19]]).toEqual([1, 1]);
    expect(copy.orm.select({ name: projects.name }).from(projects).all()).toEqual([
      { name: 'Exported' }
    ]);
    // Compaction leaves no sanitized content in free pages.
    expect(Buffer.from(bytes).includes('Credential')).toBe(false);
    await expect(Bun.file(app.backups.root).stat()).rejects.toThrow();
    copy.close();
  });

  it('validates an imported library file and leaves the live library untouched', async () => {
    app.db.orm.insert(projects).values({ name: 'Live', created_at: 1n, updated_at: 1n }).run();
    const live = app.db.contentIdentity();
    const image = await app.backups.export();
    const foreign = await Db.deserialize(image);

    foreign.exec('CREATE TABLE foreign_table (id INTEGER)');
    const foreignImage = foreign.serialize();

    foreign.close();

    for (const bytes of [new TextEncoder().encode('not a database'), foreignImage])
      await expect(app.backups.importLibrary(bytes)).rejects.toMatchObject({
        kind: 'invalid_input'
      });

    app.content.accept = false;
    await expect(app.backups.importLibrary(image)).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    app.content.accept = true;
    // A valid file passes validation; Bun hosts replace their library by restoring a backup.
    await expect(app.backups.importLibrary(image)).rejects.toMatchObject({ kind: 'unsupported' });
    expect(app.db.contentIdentity()).toBe(live);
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
    const current = app.db.contentIdentity();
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
    app.db.close();
    await Bun.write(path + '.backups/restore.sqlite', 'damaged snapshot');
    await activatePendingRestore(path);
    app = await open(path);

    expect(await app.backups.status()).toMatchObject({
      state: 'activation-failed',
      backupId: manifest.id,
      recoveryCopy: false
    });
    expect(app.db.contentIdentity()).toBe(current);
  });

  it('accepts a previewed restore and applies it before the next open', async () => {
    app.db.orm.insert(projects).values({ name: 'Backed up', created_at: 1n, updated_at: 1n }).run();
    const manifest = await app.backups.create();

    app.db.orm
      .insert(projects)
      .values({ name: 'Created after backup', created_at: 2n, updated_at: 2n })
      .run();
    const preRestoreIdentity = app.db.contentIdentity();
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
    app.db.close();
    await activatePendingRestore(path);
    app = await open(path);

    expect(await app.backups.status()).toEqual({
      state: 'applied',
      backupId: manifest.id,
      recoveryCopy: true
    });
    expect(app.db.orm.select({ name: projects.name }).from(projects).all()).toEqual([
      { name: 'Backed up' }
    ]);
    await withSnapshot(path + '.backups/recovery.sqlite', (recovery) => {
      expect(recovery.contentIdentity()).toBe(preRestoreIdentity);
    });

    await app.backups.discardRecovery();
    expect(await app.backups.status()).toMatchObject({ state: 'idle', recoveryCopy: false });
  });
});
