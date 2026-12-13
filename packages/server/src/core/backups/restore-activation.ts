/** Applies an accepted restore before the database is opened; never replaces an open connection. */

import { backupIdSchema, MAX_BACKUP_BYTES } from '../../system/entities/backup.entity.ts';
import type { SqliteStrategy } from '../database/sqlite-strategy.service.ts';
import { digest, readJournal, writeJournal } from './backup-artifact.ts';
import type { Journal } from './backup-artifact.ts';
import {
  boundedRead,
  exists,
  invalidBackup,
  isDirectory,
  join,
  privateDirectory,
  readDirectory,
  remove,
  removeDatabase,
  rename,
  restrict
} from './backup-files.ts';
import { captureCurrent, snapshotIdentity } from './backup-snapshots.store.ts';

const partial =
  /^(scratch|recovery)\.sqlite\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.partial$/i;

/** Removes interrupted temporaries and returns the journal only when a restore awaits activation. */
async function pendingActivation(root: string): Promise<Journal | undefined> {
  await privateDirectory(root);
  await removeDatabase(join(root, 'scratch.sqlite'));

  for (const name of readDirectory(root))
    if (
      partial.test(name) ||
      (name.endsWith('.studybackup.writing') &&
        backupIdSchema.safeParse(name.slice(0, -'.studybackup.writing'.length)).success)
    )
      await remove(join(root, name));

  for (const name of ['restore.sqlite.writing', 'restore.json.writing'])
    await remove(join(root, name));

  const journal = await readJournal(root);

  if (journal?.state === 'restart-required') return journal;

  await removeDatabase(join(root, 'restore.sqlite'));
}

/** The token of the last applied restore, which fences revisions across a crash. */
export async function appliedRestoreGeneration(path: string): Promise<string | undefined> {
  if (path === ':memory:') return undefined;

  const journal = await readJournal(path + '.backups');

  return journal?.state === 'applied' ? journal.token : undefined;
}

/**
 * Replaces the database at `path` with an accepted restore, keeping one private rollback copy.
 * The staged bytes must still match the digest validated when the restore was accepted.
 */
export async function activatePendingRestore(path: string, driver: SqliteStrategy): Promise<void> {
  const root = path + '.backups';

  if (path === ':memory:' || !(await isDirectory(root))) return;

  const journal = await pendingActivation(root);

  if (!journal) return;

  const staged = join(root, 'restore.sqlite');
  const recovery = join(root, 'recovery.sqlite');
  const record = (state: Journal['state']) => writeJournal(root, { ...journal, state });
  const abandon = async (state: Journal['state']) => {
    await record(state);
    await removeDatabase(staged);
  };

  // Replacement and sidecar cleanup can be interrupted separately. Never let a restored
  // library inherit the previous device's WAL, remote cursor or pending change log.
  const finish = async () => {
    for (const suffix of ['-wal', '-shm', '-journal', ...driver.sidecars])
      await remove(path + suffix);

    await record('applied');
  };

  if (!(await exists(staged)) && (await exists(recovery))) {
    if (digest(await boundedRead(path, MAX_BACKUP_BYTES)) !== journal.sha256) throw invalidBackup();

    return finish();
  }

  const scratch = join(root, 'scratch.sqlite');

  try {
    await captureCurrent(path, scratch, MAX_BACKUP_BYTES, driver);
    const identity = await snapshotIdentity(scratch);

    if (identity !== journal.target) return await abandon('target-changed');

    await verifyStaged(staged, journal);
    await removeDatabase(recovery);
    await restrict(scratch, 0o600);
    await rename(scratch, recovery);
  } catch {
    return await abandon('activation-failed');
  } finally {
    await removeDatabase(scratch);
  }

  await rename(staged, path);
  await finish();
}

async function verifyStaged(staged: string, journal: Journal): Promise<void> {
  if (digest(await boundedRead(staged, MAX_BACKUP_BYTES)) !== journal.sha256) throw invalidBackup();

  if ((await snapshotIdentity(staged)) !== journal.restored) throw invalidBackup();
}
