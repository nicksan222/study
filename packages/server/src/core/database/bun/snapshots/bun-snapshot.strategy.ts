import { Injectable } from '@nestjs/common';
import { CryptoHasher } from 'bun';

import { backupIdSchema } from '#system/api';

import type { Snapshot } from '../../snapshots/snapshot.ts';
import { SnapshotHost, SnapshotStrategy } from '../../strategies/snapshot.strategy.ts';
import { Db } from '../db.ts';
import { serveSqlite } from '../sqlite.strategy.ts';
import {
  boundedRead,
  durableWrite,
  exists,
  isDirectory,
  join,
  privateDirectory,
  readDirectory,
  remove,
  removeDatabase,
  rename
} from './backup-files.ts';

const partial =
  /^(scratch|current|recovery)\.sqlite\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.partial$/i;

const interrupted = new Set([
  'scratch.sqlite.writing',
  'restore.sqlite.writing',
  'restore.json.writing'
]);

function isInterruptedWrite(name: string): boolean {
  return (
    interrupted.has(name) ||
    partial.test(name) ||
    (name.endsWith('.studybackup.writing') &&
      backupIdSchema.safeParse(name.slice(0, -'.studybackup.writing'.length)).success)
  );
}

/** Owner-only files in a private directory beside the library, replaced by rename. */
@Injectable()
@SnapshotHost({ atomicReplace: true })
export class BunSnapshotStrategy extends SnapshotStrategy {
  readonly prepare = privateDirectory;
  readonly exists = exists;
  readonly read = boundedRead;
  readonly write = durableWrite;
  readonly writeDatabase = durableWrite;
  readonly remove = remove;
  readonly removeDatabase = removeDatabase;

  async reopen(root: string): Promise<boolean> {
    if (!(await isDirectory(root))) return false;

    await privateDirectory(root);

    for (const name of readDirectory(root))
      if (isInterruptedWrite(name)) await remove(join(root, name));

    return true;
  }

  async names(root: string): Promise<string[]> {
    return readDirectory(root);
  }

  async digest(path: string): Promise<string> {
    const hasher = new CryptoHasher('sha256');

    for await (const piece of Bun.file(path).stream()) hasher.update(piece);

    return hasher.digest('hex');
  }

  async replace(staged: string, path: string): Promise<void> {
    // The closed library holds everything in its one file; SQLite must not find an older log.
    for (const suffix of ['-wal', '-shm']) await remove(path + suffix);

    await rename(staged, path);
  }

  supportedSchema(): Promise<string> {
    return Db.supportedSnapshotIdentity();
  }

  async open(path: string): Promise<Snapshot> {
    const db: Db = await Db.openSnapshot(path);

    return {
      orm: serveSqlite(db),
      schemaIdentity: () => db.schemaIdentity(),
      contentIdentity: () => db.contentIdentity(),
      detach: () => db.detach(),
      compact: () => db.compact(),
      copy: (target) => db.snapshot(target),
      close: () => db.close()
    };
  }
}

/** Opens a validated file on the synchronous driver. */
export async function withSnapshot<A>(
  path: string,
  use: (snapshot: Db) => A | Promise<A>
): Promise<A> {
  const opened: Db = await Db.openSnapshot(path);

  try {
    return await use(opened);
  } finally {
    opened.close();
  }
}
