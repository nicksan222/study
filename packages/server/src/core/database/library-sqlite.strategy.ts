import { Db } from './db.ts';
import { SqliteStrategy } from './sqlite-driver.ts';
import type { SqliteHandle } from './sqlite-driver.ts';

/** A library with a sync binding opens on the Turso sync engine; any other on Bun's SQLite. */
export class LibrarySqlite extends SqliteStrategy {
  async open(path: string): Promise<SqliteHandle> {
    return (await Db.isSynced(path)) ? Db.openSynced(path) : Db.openLibrary(path);
  }
}
