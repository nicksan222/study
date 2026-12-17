import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import type { databaseRelations } from '../relations.ts';

/** The async Drizzle interface every engine serves the library through. */
export type LibraryDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

/** An open library. Callers use every engine's library the same way. */
export interface Library {
  readonly orm: LibraryDatabase;
  /**
   * Write a compact copy of the committed library that the local engine can open on its own.
   * Rejects with a `RangeError` past `maximumBytes`, and as unsupported when the engine cannot
   * produce such a file.
   */
  copy(path: string, maximumBytes: number): Promise<void>;
  /** Resolves once the engine has finished what it still owed the library, such as a sync. */
  close(): Promise<void>;
}

/**
 * Where the library is stored and how it replicates. An engine wraps one database library and
 * owns everything about it, replication included. Nest provides one engine under this token
 * and only `DatabaseService` injects it, so nothing else knows which engine is in use.
 */
export abstract class DatabaseEngine {
  /**
   * @param changed Called when the engine itself changed the library's rows, so cached reads
   *   are stale. Changes made through `orm` are the caller's own and are not reported.
   */
  abstract open(path: string, changed: () => void): Promise<Library>;
}
