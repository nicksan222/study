import { Injectable } from '@nestjs/common';
import init from '@sqlite.org/sqlite-wasm';
import type { BindableValue, Database, SAHPoolUtil, Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { migrateAsync } from 'drizzle-orm/sqlite-core';

import { StudyError } from '#api/errors';

import migrations from '../generated/migrations.json' with { type: 'json' };
import { DatabaseStrategy } from '../strategies/database.strategy.ts';
import type { Library, LibraryDatabase } from '../strategies/database.strategy.ts';
import { proxyDatabase } from '../strategies/proxy-database.ts';

/** A synchronous SQLite WASM connection served through Drizzle's asynchronous proxy driver. */
function serveWasm({ capi }: Sqlite3Static, db: Database): LibraryDatabase {
  const rows = (query: string, params: BindableValue[], mode?: 'array' | 'object') => {
    const statement = db.prepare(query);

    try {
      if (params.length > 0) statement.bind(params);

      // A statement without result columns has no names to read.
      const names = statement.columnCount > 0 ? statement.getColumnNames() : [];
      const result = [];

      while (statement.step()) {
        // Integers are read as 64-bit values: `get` would round them to doubles.
        const values = names.map((_, column) =>
          capi.sqlite3_column_type(statement, column) === capi.SQLITE_INTEGER
            ? capi.sqlite3_column_int64(statement, column)
            : statement.get(column)
        );

        result.push(
          mode === 'object'
            ? Object.fromEntries(names.map((name, column) => [name, values[column]]))
            : values
        );
      }

      return result;
    } finally {
      statement.finalize();
    }
  };

  return proxyDatabase({
    rows,
    run: (query, params: BindableValue[]) => {
      rows(query, params);

      return { changes: db.changes() };
    }
  });
}

/**
 * The library as SQLite compiled to WebAssembly. A file path lives in the origin private file
 * system, which only a worker can open; `:memory:` needs no storage.
 */
@Injectable()
export class WasmSqliteStrategy extends DatabaseStrategy {
  private sqlite: Promise<Sqlite3Static> | undefined;
  private pool: Promise<SAHPoolUtil> | undefined;

  async serves(): Promise<boolean> {
    return true;
  }

  async open(path: string): Promise<Library> {
    const sqlite = await (this.sqlite ??= init());
    const db = await this.connect(sqlite, path);

    try {
      const orm = serveWasm(sqlite, db);

      // SQLite table rebuilds must disable foreign keys before the migrator's transaction.
      db.exec('PRAGMA foreign_keys = OFF;');
      await migrateAsync(migrations, orm);
      // oxlint-disable-next-line study/turso-compatible-sql -- The local file also fires delete guards under REPLACE.
      db.exec('PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;');

      return {
        orm,
        close: async () => {
          db.close();
        },
        copy: async () => {
          throw new StudyError('unsupported', 'Library copies are unavailable in the browser');
        }
      };
    } catch (error) {
      db.close();

      throw error;
    }
  }

  private async connect(sqlite: Sqlite3Static, path: string): Promise<Database> {
    if (path === ':memory:') return new sqlite.oo1.DB(path);

    const pool = await (this.pool ??= sqlite.installOpfsSAHPoolVfs({ name: 'study' }));

    return new pool.OpfsSAHPoolDb(path);
  }
}
