import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { DatabaseStrategy } from '../../../strategies/database.strategy.ts';
import type { Library, LibraryDatabase } from '../../../strategies/database.strategy.ts';
import { proxyDatabase } from '../../../strategies/proxy-database.ts';
import { Db } from '../../db.ts';
import type { SqliteBinding, SqliteRow } from '../../sqlite-runtime.ts';

/** A synchronous Bun SQLite connection served through Drizzle's asynchronous proxy driver. */
export function serveSqlite({ sqlite }: Db): LibraryDatabase {
  return proxyDatabase({
    rows: (query, params: SqliteBinding[], mode) => {
      const statement = sqlite.query<SqliteRow, SqliteBinding[]>(query);

      return mode === 'object' ? statement.all(...params) : statement.values(...params);
    },
    run: (query, params: SqliteBinding[]) => sqlite.query(query).run(...params)
  });
}

/** The library as one SQLite file on this machine. It has no remote. */
@Injectable()
export class SqliteStrategy extends DatabaseStrategy {
  async serves(): Promise<boolean> {
    return true;
  }

  async open(path: string): Promise<Library> {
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
}
