import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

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
