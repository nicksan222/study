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

/**
 * Host port: the private files a host keeps beside the library for backups and restores. Paths
 * below the library's `.backups` root name database files, which SQLite can open, or plain
 * files. Reads of absent, empty or oversized files fail.
 */
export abstract class SnapshotStore {
  /** Whether `replace` is all or nothing. Otherwise an interruption can tear the library. */
  abstract readonly atomicReplace: boolean;

  /** Creates the root for a library that has none. */
  abstract prepare(root: string): Promise<void>;
  /** Clears what an interrupted write left in `root`; `false` when there is no such root. */
  abstract reopen(root: string): Promise<boolean>;
  /** The names of the plain files in `root`. */
  abstract names(root: string): Promise<string[]>;
  abstract exists(path: string): Promise<boolean>;
  abstract read(path: string, maximum: number): Promise<Uint8Array>;
  /** Replaces a plain file; readers never see a partial one. */
  abstract write(path: string, content: Uint8Array | string): Promise<void>;
  abstract writeDatabase(path: string, bytes: Uint8Array): Promise<void>;
  abstract remove(path: string): Promise<void>;
  /** Removes a database file and what SQLite keeps beside it. */
  abstract removeDatabase(path: string): Promise<void>;
  /** The SHA-256 of a database file. */
  abstract digest(path: string): Promise<string>;
  /** Puts the closed database file `staged` in the place of the closed one at `path`. */
  abstract replace(staged: string, path: string): Promise<void>;
  /** The schema identity this version accepts. */
  abstract supportedSchema(): Promise<string>;
  /** Opens a file after checking its exact schema, then its integrity. */
  protected abstract open(path: string): Promise<Snapshot>;

  async use<T>(path: string, work: (snapshot: Snapshot) => T | Promise<T>): Promise<T> {
    const snapshot = await this.open(path);

    try {
      return await work(snapshot);
    } finally {
      snapshot.close();
    }
  }
}
