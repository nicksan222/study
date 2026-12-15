import { Db } from './db.ts';
import type { SqliteHandle } from './sqlite-strategy.types.ts';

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
