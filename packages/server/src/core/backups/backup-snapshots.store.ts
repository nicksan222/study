import type { Transaction } from '../database/database.service.ts';
import { Db, sql } from '../database/index.ts';
import type { DbTransaction } from '../database/index.ts';

/** A transaction over a detached snapshot: no revisions, no change hints. */
export interface SnapshotTransaction extends Transaction {
  contentIdentity(): string;
}

/** A database file opened apart from the application connection. */
export interface Snapshot {
  /** Folds the write-ahead log into the file and leaves it as one self-contained file. */
  detach(): void;
  /** Detaches the file and rebuilds its pages, so no deleted content survives in free pages. */
  compact(): void;
  schemaIdentity(): string;
  contentIdentity(): string;
  transaction<T>(work: (tx: SnapshotTransaction) => T): T;
  /** Copies the snapshot to `path`; fails past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void>;
  /** Serializes the snapshot as one database image; fails past `maximumBytes`. */
  serialize(maximumBytes: number): Uint8Array;
  close(): void;
}

export function snapshotTransaction(db: DbTransaction): SnapshotTransaction {
  return {
    orm: db.orm,
    contentIdentity: () => db.contentIdentity(),
    transaction: (_changes, work) => db.transaction((inner) => work(snapshotTransaction(inner)))
  };
}

function detach(db: Db): void {
  db.orm.run(sql`PRAGMA wal_checkpoint(TRUNCATE)`);
  db.orm.run(sql`PRAGMA journal_mode = 'delete'`);
}

function snapshot(db: Db): Snapshot {
  return {
    detach: () => detach(db),
    compact: () => {
      detach(db);
      db.orm.run(sql`VACUUM`);
    },
    schemaIdentity: () => db.schemaIdentity(),
    contentIdentity: () => db.contentIdentity(),
    transaction: (work) => db.transaction((tx) => work(snapshotTransaction(tx))),
    copy: async (path, maximumBytes) => {
      await db.snapshot(path, maximumBytes);
    },
    serialize: (maximumBytes) => db.serialize(maximumBytes),
    close: () => db.close()
  };
}

export function supportedSnapshotIdentity(): Promise<string> {
  return Db.supportedSnapshotIdentity();
}

export async function openSnapshot(path: string): Promise<Snapshot> {
  return snapshot(await Db.openSnapshot(path));
}

/** Opens a serialized database image in memory, apart from every file. */
export async function deserializeSnapshot(image: Uint8Array): Promise<Snapshot> {
  return snapshot(await Db.deserialize(image));
}

/** Opens an untrusted database image in memory once it has the supported schema and integrity. */
export async function openSnapshotImage(image: Uint8Array): Promise<Snapshot> {
  return snapshot(await Db.deserializeSnapshot(image));
}

export async function withSnapshot<A>(path: string, use: (snapshot: Snapshot) => A): Promise<A> {
  const opened = await openSnapshot(path);

  try {
    return use(opened);
  } finally {
    opened.close();
  }
}
