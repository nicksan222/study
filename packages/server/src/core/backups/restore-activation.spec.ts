import { expect, test } from 'vite-plus/test';

import { temporaryTestDirectory } from '../../../test/testing/support/resources.ts';
import { backupIdSchema, restoreTokenSchema } from '../../system/entities/backup.entity.ts';
import { Db, projects } from '../database/index.ts';
import { Turso } from '../database/turso.ts';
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

  await activatePendingRestore(path, new Turso());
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

test('finishes interrupted sidecar cleanup only for the exact accepted replacement', async () => {
  await using directory = await temporaryTestDirectory();
  const path = directory.path + '/library.sqlite';
  const root = path + '.backups';
  const recovery = root + '/recovery.sqlite';
  const snapshot = await Db.open(path);

  await Bun.$`mkdir ${root}`.quiet();
  const token = restoreTokenSchema.parse(crypto.randomUUID());
  const restored = snapshot.contentIdentity();

  try {
    await snapshot.snapshot(recovery);
  } finally {
    snapshot.close();
  }

  const bytes = await Bun.file(path).bytes();

  await writeJournal(root, {
    state: 'restart-required',
    token,
    backupId: backupIdSchema.parse(crypto.randomUUID()),
    target: restored,
    restored,
    sha256: digest(bytes)
  });
  const changes = path + '-changes';

  await Bun.write(changes, 'obsolete cursor');
  await Bun.write(path, 'unexpected file');
  await expect(activatePendingRestore(path, new Turso())).rejects.toMatchObject({
    kind: 'invalid_input'
  });
  expect(await Bun.file(changes).text()).toBe('obsolete cursor');
  await Bun.write(path, bytes);
  await activatePendingRestore(path, new Turso());
  expect(await Bun.file(changes).exists()).toBe(false);
  expect(await Bun.file(recovery).exists()).toBe(true);
  await expect(appliedRestoreGeneration(path)).resolves.toBe(token);
});
