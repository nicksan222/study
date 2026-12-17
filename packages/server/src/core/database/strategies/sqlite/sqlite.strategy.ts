import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/sqlite-proxy';

import { Db, libraryCodecs } from '../../db.ts';
import { databaseRelations } from '../../relations.ts';
import { LocalSqliteProxy } from '../../sqlite-runtime.ts';
import type { DatabaseStrategy, LibraryDatabase } from '../database.strategy.ts';

/** A synchronous Bun SQLite connection served through Drizzle's asynchronous proxy driver. */
export function serveSqlite(db: Db): LibraryDatabase {
  return drizzle(new LocalSqliteProxy(db.sqlite), {
    relations: databaseRelations,
    codecs: libraryCodecs
  });
}

/** The library as one SQLite file on this machine. It has no remote. */
export const sqliteStrategy: DatabaseStrategy = {
  serves: async () => true,
  async open(path) {
    const db = await Db.open(path);

    try {
      if (path !== ':memory:') await Db.validateSnapshot(path);
    } catch (error) {
      db.close();

      throw error;
    }

    const orm = serveSqlite(db);

    return {
      orm,
      close: async () => db.close(),
      copy: async (target, maximumBytes) => {
        const pages = await orm.get<{ bytes: number | bigint }>(
          sql`SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()`
        );

        if (Number(pages?.bytes ?? 0) > maximumBytes)
          throw new RangeError('Snapshot exceeds size bound');

        await Bun.file(target)
          .delete()
          .catch(() => {});
        await orm.run(sql`VACUUM INTO ${target}`);
      }
    };
  }
};
