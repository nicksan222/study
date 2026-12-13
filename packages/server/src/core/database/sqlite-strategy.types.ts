import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import type { databaseRelations } from './relations.ts';

export type LocalDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

export type Destination = { url: string; authToken: string };

/** A driver can expose local SQL without exposing a network capability. */
export interface SqliteHandle {
  readonly orm: LocalDatabase;
  close(): Promise<void>;
  sync?(remote: Destination): Promise<void>;
}
