import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/sqlite-proxy';

import { libraryCodecs } from '../../../library-codecs.ts';
import { databaseRelations } from '../../../relations.ts';
import { DatabaseStrategy } from '../../../strategies/database.strategy.ts';
import type { Library, LibraryDatabase } from '../../../strategies/database.strategy.ts';
import { Db } from '../../db.ts';
import type { SqliteBinding, SqliteRow } from '../../sqlite-runtime.ts';

/** A synchronous Bun SQLite connection served through Drizzle's asynchronous proxy driver. */
export function serveSqlite({ sqlite }: Db): LibraryDatabase {
  // Drizzle maps positional rows for typed queries and returns named columns for raw SQL.
  // Typed as loosely as Drizzle's own executor signatures, which overload on the row mode.
  const rows = (query: string, params: SqliteBinding[], mode?: 'array' | 'object'): any[] => {
    const statement = sqlite.query<SqliteRow, SqliteBinding[]>(query);

    return mode === 'object' ? statement.all(...params) : statement.values(...params);
  };

  return drizzle(
    {
      run: async (query, params) => sqlite.query(query).run(...params),
      all: async (query, params, mode) => rows(query, params, mode),
      get: async (query, params, mode) => rows(query, params, mode)[0]
    },
    { relations: databaseRelations, codecs: libraryCodecs }
  );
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
