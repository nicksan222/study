import { Injectable } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import { StudyError } from '../../api/errors.ts';
import { backupScopeSchema } from '../../system/entities/backup.entity.ts';
import type { BackupScope } from '../../system/entities/backup.entity.ts';
import { Clock } from '../clock/clock.service.ts';
import { DatabaseConnection } from '../database/database-connection.service.ts';
import type { Transaction } from '../database/database.service.ts';
import { Db } from '../database/index.ts';
import { temporaryDatabase } from '../workflows/testing/database-files.ts';
import { BackupParticipant } from './backup-participant.decorator.ts';
import { BackupSnapshotsRepository } from './backup-snapshots.repository.ts';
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

  validateBackup(_tx: Transaction): boolean {
    return this.accept;
  }

  sanitizeBackup(_tx: Transaction): void {
    this.sanitized += 1;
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
    await Bun.$`rm -rf ${path} ${path}-wal ${path}-shm ${path}.backups`.quiet();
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
    const manifest = await app.backups.create();
    const preview = await app.backups.previewRestore(manifest.id);
    const input = {
      token: preview.token,
      backupId: manifest.id,
      target: preview.target,
      sha256: manifest.sha256,
      acknowledgeReplacement: true as const
    };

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

    await app.backups.discardRecovery();
    expect(await app.backups.status()).toMatchObject({ state: 'idle', recoveryCopy: false });
  });
});
