import type { Transaction } from '../database/database.service.ts';
import { Db, sql } from '../database/index.ts';
import { inTransaction, LiveDatabase } from '../database/live-database.ts';
import type { LiveTransaction } from '../database/live-database.ts';
import { exportSnapshot } from '../database/live-snapshot.ts';
import { LocalSqlite } from '../database/sqlite-strategy.service.ts';
import type { SqliteStrategy } from '../database/sqlite-strategy.service.ts';

function snapshotTransaction(db: LiveTransaction): Transaction {
  return {
    orm: db.orm,
    transaction: (_changes, work) => db.transaction((inner) => work(snapshotTransaction(inner)))
  };
}

/** Validate untrusted files before opening with the local-only driver. Never start CDC here. */
export async function inspectSnapshot<T>(
  path: string,
  work: (tx: Transaction) => T | Promise<T>
): Promise<T> {
  const local = await new LocalSqlite().open(path, 'snapshot');

  try {
    const result = await local.orm.transaction((tx) =>
      inTransaction(tx, (inner) => work(snapshotTransaction(inner)))
    );

    await local.orm.run(sql`PRAGMA wal_checkpoint(TRUNCATE)`);

    return result;
  } finally {
    await local.close();
  }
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
    db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE; VACUUM;');
  });
}

export async function captureCurrent(
  path: string,
  scratch: string,
  maximumBytes: number,
  driver: SqliteStrategy
): Promise<void> {
  if (!(await driver.hasSyncHistory?.(path))) {
    await withSnapshot(path, (db: Db) => db.snapshot(scratch, maximumBytes));
    await Db.checkpointFile(path);

    return;
  }

  const db = await LiveDatabase.open(path, driver);

  try {
    await exportSnapshot(db, scratch, maximumBytes);
  } finally {
    await db.close();
  }
}
