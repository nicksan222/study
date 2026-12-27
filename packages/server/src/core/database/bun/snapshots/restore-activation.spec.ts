import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { backupIdSchema, restoreTokenSchema } from '#system/api';

import { temporaryTestDirectory } from '../../../../../test/testing/support/resources.ts';
import { RestoreActivation } from '../../restore-activation.ts';
import { projects } from '../../schema.ts';
import { SnapshotService } from '../../snapshot.service.ts';
import { Db } from '../db.ts';
import { BunSnapshotStrategy } from './bun-snapshot.strategy.ts';

test('keeps content written after restore acceptance and discards the stale staged file', async () => {
  const module = await Test.createTestingModule({
    imports: [DiscoveryModule],
    providers: [BunSnapshotStrategy, SnapshotService, RestoreActivation]
  }).compile();
  const activation = module.get(RestoreActivation);
  const snapshots = module.get(SnapshotService);

  await using directory = await temporaryTestDirectory();
  const path = `${directory.path}/live.sqlite`;
  const files = snapshots.files(path);
  const { root, staged } = files;
  const db = await Db.open(path);
  let current: string;

  try {
    await Bun.$`mkdir ${root}`.quiet();

    const target = db.contentIdentity();

    await db.snapshot(staged);
    await files.record({
      state: 'restart-required',
      token: restoreTokenSchema.parse(crypto.randomUUID()),
      backupId: backupIdSchema.parse(crypto.randomUUID()),
      target,
      restored: target,
      sha256: await snapshots.host.digest(staged)
    });
    db.orm
      .insert(projects)
      .values({ name: 'Written after acceptance', created_at: 5n, updated_at: 5n })
      .run();
    current = db.contentIdentity();
    expect(current).not.toBe(target);
  } finally {
    db.close();
  }

  await activation.activate(path);
  await expect(files.journal()).resolves.toMatchObject({ state: 'target-changed' });
  await expect(Bun.file(staged).exists()).resolves.toBe(false);
  await expect(Bun.file(files.recovery).exists()).resolves.toBe(false);
  await expect(activation.appliedGeneration(path)).resolves.toBeUndefined();

  const reopened = await Db.open(path);

  try {
    expect(reopened.contentIdentity()).toBe(current);
  } finally {
    reopened.close();
  }
});
