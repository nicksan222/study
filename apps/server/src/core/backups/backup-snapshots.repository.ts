import { Injectable } from '@nestjs/common';
import { Db, sql } from '@study/db';
import type { DbTransaction } from '@study/db';

import type { Transaction } from '../database/database.service.ts';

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
  contentIdentity(): string;
  transaction<T>(work: (tx: SnapshotTransaction) => T): T;
  /** Copies the snapshot to `path`; fails past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void>;
  close(): void;
}

function snapshotTransaction(db: DbTransaction): SnapshotTransaction {
  return {
    orm: db.orm,
    exec: (statement) => db.exec(statement),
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
    contentIdentity: () => db.contentIdentity(),
    transaction: (work) => db.transaction((tx) => work(snapshotTransaction(tx))),
    copy: async (path, maximumBytes) => {
      await db.snapshot(path, maximumBytes);
    },
    close: () => db.close()
  };
}

/** Checks a database file against the exact application schema and returns its schema identity. */
export function validateSnapshotSchema(path: string): Promise<string> {
  return Db.validateSnapshot(path);
}

export async function openSnapshot(path: string): Promise<Snapshot> {
  return snapshot(await Db.openSnapshot(path));
}

export async function withSnapshot<A>(path: string, use: (snapshot: Snapshot) => A): Promise<A> {
  const opened = await openSnapshot(path);

  try {
    return use(opened);
  } finally {
    opened.close();
  }
}

/** What backups read from the application connection. */
@Injectable()
export class BackupSnapshotsRepository {
  constructor(private readonly db: Db) {}

  get path(): string {
    return this.db.path;
  }

  contentIdentity(): string {
    return this.db.contentIdentity();
  }

  /** Copies the live database to `path`; fails past `maximumBytes`. */
  async copy(path: string, maximumBytes: number): Promise<void> {
    await this.db.snapshot(path, maximumBytes);
  }

  read<T>(work: (tx: SnapshotTransaction) => T): T {
    return this.db.transaction((tx) => work(snapshotTransaction(tx)));
  }
}
