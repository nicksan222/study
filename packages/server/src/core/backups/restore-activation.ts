/** Applies an accepted restore before the database is opened; never replaces an open connection. */

import { StudyError } from '../../api/errors.ts';
import { backupIdSchema, MAX_BACKUP_BYTES } from '../../system/entities/backup.entity.ts';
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
import { openSnapshot, withSnapshot } from './backup-snapshots.store.ts';
import type { Snapshot } from './backup-snapshots.store.ts';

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
export async function activatePendingRestore(path: string): Promise<void> {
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

  let current: Snapshot | undefined;

  try {
    current = await openSnapshot(path);
  } catch {
    return abandon('activation-failed');
  }

  try {
    const identity = current.contentIdentity();

    // A crash after the atomic replacement and before the journal recorded it.
    if (identity === journal.restored && (await exists(recovery))) return await record('applied');

    if (identity !== journal.target) return await abandon('target-changed');

    await verifyStaged(staged, journal);
    await removeDatabase(recovery);
    await current.copy(recovery, MAX_BACKUP_BYTES);
    await restrict(recovery, 0o600);
    current.detach();
    current.close();
    current = undefined;
    await remove(path + '-wal');
    await remove(path + '-shm');
    await rename(staged, path);
    await record('applied');
  } catch (cause) {
    if (!current) throw cause;

    // Before the replacement the current database stays usable and the restore can be retried.
    await abandon('activation-failed');
  } finally {
    current?.close();
  }
}

async function verifyStaged(staged: string, journal: Journal): Promise<void> {
  if (digest(await boundedRead(staged, MAX_BACKUP_BYTES)) !== journal.sha256) throw invalidBackup();

  await withSnapshot(staged, (snapshot) => {
    if (snapshot.contentIdentity() !== journal.restored) throw invalidBackup();
  });
}

/** A host replaces its library by restoring a managed backup, which keeps a recovery copy. */
export function stageLibrary(_path: string, _image: Uint8Array): Promise<void> {
  return Promise.reject(
    new StudyError('unsupported', 'Import a library by restoring a managed backup')
  );
}
