import { expect, test } from 'vite-plus/test';

import { backupIdSchema, restoreTokenSchema } from '#system/api';

import { temporaryTestDirectory } from '../../../../../test/testing/support/resources.ts';
import { projects } from '../../schema.ts';
import { Db } from '../db.ts';
import { digest, readJournal, writeJournal } from './backup-artifact.ts';
import { activatePendingRestore, appliedRestoreGeneration } from './restore-activation.ts';

test('keeps content written after restore acceptance and discards the stale staged file', async () => {
  await using directory = await temporaryTestDirectory();
  const path = `${directory.path}/live.sqlite`;
  const root = path + '.backups';
  const staged = `${root}/restore.sqlite`;
  const db = await Db.open(path);
  let current: string;

  try {
    await Bun.$`mkdir ${root}`.quiet();
    const target = db.contentIdentity();

    await db.snapshot(staged);
    await writeJournal(root, {
      state: 'restart-required',
      token: restoreTokenSchema.parse(crypto.randomUUID()),
      backupId: backupIdSchema.parse(crypto.randomUUID()),
      target,
      restored: target,
      sha256: digest(await Bun.file(staged).bytes())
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

  await activatePendingRestore(path);
  await expect(readJournal(root)).resolves.toMatchObject({ state: 'target-changed' });
  await expect(Bun.file(staged).exists()).resolves.toBe(false);
  await expect(Bun.file(`${root}/recovery.sqlite`).exists()).resolves.toBe(false);
  await expect(appliedRestoreGeneration(path)).resolves.toBeUndefined();

  const reopened = await Db.open(path);

  try {
    expect(reopened.contentIdentity()).toBe(current);
  } finally {
    reopened.close();
  }
});
