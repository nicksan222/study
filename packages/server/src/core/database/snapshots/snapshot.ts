import { StudyError } from '#api/errors';

import type { LibraryDatabase, Transaction } from '../strategies/database.strategy.ts';

export const invalidBackup = () =>
  new StudyError('invalid_input', 'Invalid or incompatible backup');

/** A validated database file opened apart from the application connection. */
export interface Snapshot {
  readonly orm: LibraryDatabase;
  /** Exact migrator-owned schema identity. */
  schemaIdentity(): string;
  contentIdentity(): string;
  /** Leaves everything in the one database file, so it can be moved or read as bytes. */
  detach(): void;
  /** Detaches the file and rebuilds its pages, so nothing removed survives in free ones. */
  compact(): void;
  /** Writes the snapshot to a private file at `path`, replacing it, whatever its size. */
  copy(path: string): Promise<void>;
  close(): void;
}

/** Runs `work` on a snapshot as a transaction without revisions or change hints. */
export function inspectSnapshot<T>(
  { orm }: Snapshot,
  work: (tx: Transaction) => T | Promise<T>
): Promise<T> {
  return orm.transaction(async (tx) => work(tx));
}
