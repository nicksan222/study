import { drizzle } from 'drizzle-orm/sqlite-proxy';

import { libraryCodecs } from '../library-codecs.ts';
import { databaseRelations } from '../relations.ts';
import type { LibraryDatabase } from './database.strategy.ts';

/**
 * A synchronous SQLite connection. Drizzle maps positional rows for typed queries and reads
 * named columns for raw SQL. Typed as loosely as Drizzle's own executor signatures, which
 * overload on the row mode.
 */
export type SqliteConnection = {
  rows(query: string, params: any[], mode?: 'array' | 'object'): any[];
  /** Runs a statement for its effect and reports the rows it changed. */
  run(query: string, params: any[]): { changes: number };
};

/** Serves a synchronous SQLite connection through Drizzle's asynchronous proxy driver. */
export function proxyDatabase(connection: SqliteConnection): LibraryDatabase {
  return drizzle(
    {
      run: async (query, params) => connection.run(query, params),
      all: async (query, params, mode) => connection.rows(query, params, mode),
      get: async (query, params, mode) => connection.rows(query, params, mode)[0]
    },
    { relations: databaseRelations, codecs: libraryCodecs }
  );
}
