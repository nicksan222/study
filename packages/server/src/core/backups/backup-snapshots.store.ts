import type { Transaction } from '../database/database.service.ts';
import { Db, sql } from '../database/index.ts';
import type { LibraryTransaction } from '../database/strategies/database.strategy.ts';
import { serveSqlite } from '../database/strategies/sqlite/sqlite.strategy.ts';

function snapshotTransaction(db: LibraryTransaction): Transaction {
  return {
    orm: db,
    transaction: (_changes, work) =>
      db.transaction(async (inner) => work(snapshotTransaction(inner)))
  };
}

/** Reads a detached file as a transaction without revisions or change hints. */
export async function inspectSnapshot<T>(
  path: string,
  work: (tx: Transaction) => T | Promise<T>
): Promise<T> {
  const local = await Db.openSnapshot(path);
  const orm = serveSqlite(local);

  try {
    const result = await orm.transaction(async (tx) => work(snapshotTransaction(tx)));

    await orm.run(sql`PRAGMA wal_checkpoint(TRUNCATE)`);

    return result;
  } finally {
    local.close();
  }
}

/** A database file opened apart from the application connection, for restore activation. */
export interface Snapshot {
  /** Folds the write-ahead log into the file and leaves it as one self-contained file. */
  detach(): void;
  contentIdentity(): string;
  /** Copies the snapshot to `path`; fails past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void>;
  close(): void;
}

export async function openSnapshot(path: string): Promise<Snapshot> {
  const db: Db = await Db.openSnapshot(path);

  return {
    detach: () => {
      db.orm.run(sql`PRAGMA wal_checkpoint(TRUNCATE)`);
      // oxlint-disable-next-line study/turso-compatible-sql -- Leaves a local snapshot as one file.
      db.orm.run(sql`PRAGMA journal_mode = 'delete'`);
    },
    contentIdentity: () => db.contentIdentity(),
    copy: async (target, maximumBytes) => {
      await db.snapshot(target, maximumBytes);
    },
    close: () => db.close()
  };
}

export function supportedSnapshotIdentity(): Promise<string> {
  return Db.supportedSnapshotIdentity();
}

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

export function snapshotIdentity(path: string): Promise<string> {
  return withSnapshot(path, (db: Db) => db.contentIdentity());
}

export async function compactSnapshot(path: string): Promise<void> {
  await withSnapshot(path, (db) => {
    // oxlint-disable-next-line study/turso-compatible-sql -- Compacts a local snapshot file in place.
    db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE; VACUUM;');
  });
}
