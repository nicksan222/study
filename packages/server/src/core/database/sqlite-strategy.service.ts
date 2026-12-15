import { Db } from './db.ts';
import type { SqliteHandle } from './sqlite-strategy.types.ts';

export type { Destination, LocalDatabase, SqliteHandle } from './sqlite-strategy.types.ts';

export class SyncPausedError extends Error {}

export class ReplicaValidationError extends Error {}

/** Nest selects one driver. Each open owns its own transactions and credentials. */
export abstract class SqliteStrategy {
  /** Files that must be discarded with a replaced library, including the remote cursor. */
  readonly sidecars: readonly string[] = [];
  hasSyncHistory?(path: string): Promise<boolean>;

  abstract open(path: string, purpose: 'library' | 'device'): Promise<SqliteHandle>;
}

/** Local SQLite never starts replication, including when inspecting a backup. */
export class LocalSqlite extends SqliteStrategy {
  async open(
    path: string,
    purpose: 'library' | 'device' | 'snapshot' = 'library'
  ): Promise<SqliteHandle> {
    return Db.openAsync(path, purpose === 'snapshot' ? 'snapshot' : 'library');
  }
}
