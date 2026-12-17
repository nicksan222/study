import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import type { databaseRelations } from '../relations.ts';
import { sqliteStrategy } from './sqlite/sqlite.strategy.ts';
import { tursoStrategy } from './turso/turso.strategy.ts';

/** The async Drizzle database every strategy serves the library through. */
export type LibraryDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

/** A Drizzle transaction or savepoint on the library. */
export type LibraryTransaction = Parameters<Parameters<LibraryDatabase['transaction']>[0]>[0];

/** An open library. */
export interface Library {
  readonly orm: LibraryDatabase;
  /** Writes a compact copy the SQLite strategy can open; a `RangeError` past `maximumBytes`. */
  copy(path: string, maximumBytes: number): Promise<void>;
  close(): Promise<void>;
}

/** One Drizzle driver for the library, with everything that driver needs, sync included. */
export interface DatabaseStrategy {
  /** Whether this strategy is the one to open the library at `path`. */
  serves(path: string): Promise<boolean>;
  /** @param changed Called when the strategy itself brought rows in from elsewhere. */
  open(path: string, changed: () => void): Promise<Library>;
}

/** In order of preference; SQLite opens every library no other strategy claims. */
export const databaseStrategies: readonly DatabaseStrategy[] = [tursoStrategy, sqliteStrategy];

export async function selectDatabaseStrategy(
  path: string,
  strategies = databaseStrategies
): Promise<DatabaseStrategy> {
  for (const strategy of strategies) if (await strategy.serves(path)) return strategy;

  throw new Error('No database strategy serves this library');
}
