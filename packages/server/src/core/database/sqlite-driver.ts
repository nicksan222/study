import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import { Db } from './db.ts';
import type { databaseRelations } from './relations.ts';

export type LocalDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

/** An open library file behind the async Drizzle interface every driver serves. */
export interface SqliteHandle {
  readonly orm: LocalDatabase;
  close(): Promise<void>;
}

/** Nest selects one driver. Each open owns its own transactions and credentials. */
export abstract class SqliteStrategy {
  abstract open(path: string): Promise<SqliteHandle>;
}

/** Local SQLite never starts replication, including when inspecting a backup. */
export class LocalSqlite extends SqliteStrategy {
  open(path: string): Promise<SqliteHandle> {
    return Db.openAsync(path, 'library');
  }
}
