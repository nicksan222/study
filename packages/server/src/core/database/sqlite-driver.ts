import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import type { databaseRelations } from './relations.ts';

export type LocalDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

/** A remote a replica exchanges changes with, and the token that admits it. */
export interface SyncRemote {
  readonly url: string;
  readonly token: string;
}

/** A library the sync engine can replicate. */
export interface Replica {
  /** Pushes local changes to `remote`, pulls its changes and checkpoints; true if it pulled any. */
  exchange(remote: SyncRemote): Promise<boolean>;
}

/** An open library file behind the async Drizzle interface every driver serves. */
export interface SqliteHandle {
  readonly orm: LocalDatabase;
  /** The device whose workflow work this open runs; see `workflow-engine/shared.ts`. */
  readonly device: string;
  /** Present when the library is open on the sync engine. */
  readonly replica?: Replica;
  close(): Promise<void>;
}

/** Nest selects one driver. Each open owns its own transactions and credentials. */
export abstract class SqliteStrategy {
  abstract open(path: string): Promise<SqliteHandle>;
}
