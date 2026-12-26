import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import type { databaseRelations } from '../relations.ts';

/** The async Drizzle database the host's strategy serves the library through. */
export type LibraryDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

/** A Drizzle transaction or savepoint on the library. */
export type Transaction = Parameters<Parameters<LibraryDatabase['transaction']>[0]>[0];

/** An open library. */
export interface Library {
  readonly orm: LibraryDatabase;
  /** Writes a self-contained copy the strategy can open; a `RangeError` past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void>;
  close(): Promise<void>;
}

/** Host port: the host's SQLite driver for the library, served through Drizzle. */
export abstract class DatabaseStrategy {
  abstract open(path: string): Promise<Library>;
}
