import type { SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import type { Fetch } from '../http/http-fetch.service.ts';
import type { databaseRelations } from './relations.ts';

export type LocalDatabase = SQLiteAsyncDatabase<
  'async',
  { changes: number },
  typeof databaseRelations
>;

export type Destination = { url: string; authToken: string; fetch?: Fetch };

/** A driver can expose local SQL without exposing a network capability. */
export interface SqliteHandle {
  readonly orm: LocalDatabase;
  close(): Promise<void>;
  /** Return true only if peer writes changed this handle's view. */
  sync?(remote: Destination): Promise<boolean>;
}
