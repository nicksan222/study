import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import type { databaseRelations } from '../relations.ts';

/** The async Drizzle interface every engine serves the library through. */
export type LibraryDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

/** What one exchange with the library's remote brought in. */
export interface SyncResult {
  /** True when the exchange changed local rows, so cached reads are stale. */
  readonly pulled: boolean;
}

/** An open library. Callers use every engine's handle the same way. */
export interface EngineHandle {
  readonly orm: LibraryDatabase;
  /**
   * Exchange committed changes with the library's remote. An engine without a remote answers
   * that nothing was pulled. The caller keeps transactions out while this runs.
   */
  sync(): Promise<SyncResult>;
  /**
   * Write a compact copy of the committed library that the local engine can open on its own.
   * Rejects with a `RangeError` past `maximumBytes`, and as unsupported when the engine cannot
   * produce such a file.
   */
  copy(path: string, maximumBytes: number): Promise<void>;
  close(): Promise<void>;
}

/**
 * Where the library is stored and how it replicates. Nest provides one engine under this token;
 * `DatabaseService` is its only consumer, so nothing else knows which engine is in use.
 */
export abstract class DatabaseEngine {
  abstract open(path: string): Promise<EngineHandle>;
}

/** An engine that takes over the library files it recognises as its own. */
export abstract class ReplicatedEngine extends DatabaseEngine {
  /** True when this engine must open the file. Reads without writing. */
  abstract serves(path: string): Promise<boolean>;
}
