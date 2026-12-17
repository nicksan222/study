import { Db } from './db.ts';
import { SqliteStrategy } from './sqlite-driver.ts';
import type { SqliteHandle } from './sqlite-driver.ts';

/** Local SQLite never starts replication, including when inspecting a backup. */
export class LocalSqlite extends SqliteStrategy {
  open(path: string): Promise<SqliteHandle> {
    return Db.openLibrary(path);
  }
}
