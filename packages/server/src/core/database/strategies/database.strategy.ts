import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import type { databaseRelations } from '../relations.ts';

/** The async Drizzle database every strategy serves the library through. */
export type LibraryDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

/** A Drizzle transaction or savepoint on the library. */
export type LibraryTransaction = Parameters<Parameters<LibraryDatabase['transaction']>[0]>[0];

/** An open library. */
export interface Library {
  readonly orm: LibraryDatabase;
  /** Writes a compact copy the SQLite strategy can open; a `RangeError` past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void>;
  close(): Promise<void>;
}

/** One Drizzle driver for the library, with everything that driver needs, sync included. */
export abstract class DatabaseStrategy {
  /** Whether this strategy is the one to open the library at `path`. */
  abstract serves(path: string): Promise<boolean>;
  abstract open(path: string): Promise<Library>;
}
