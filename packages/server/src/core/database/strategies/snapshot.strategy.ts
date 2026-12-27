import { DiscoveryService } from '@nestjs/core';

import type { Snapshot } from '../snapshots/snapshot.ts';

/** What the rest of the server must know about a host's private files. */
export interface SnapshotHostOptions {
  /** Whether `replace` is all or nothing. Otherwise an interruption can tear the library. */
  readonly atomicReplace: boolean;
}

/**
 * Registers the strategy that keeps snapshots on the running host. `SnapshotService` discovers
 * it, so a host module only lists its strategy as a provider.
 */
export const SnapshotHost = DiscoveryService.createDecorator<SnapshotHostOptions>();

/**
 * The private files a host keeps beside the library for backups and restores. Paths below the
 * library's `.backups` root name database files, which SQLite can open, or plain files. Reads of
 * absent, empty or oversized files fail. The services own everything that does not depend on the
 * host: closing snapshots, the names of the files, and the steps of a backup or restore.
 */
export abstract class SnapshotStrategy {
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
  /** Opens a file after checking its exact schema, then its integrity. The caller closes it. */
  abstract open(path: string): Promise<Snapshot>;
}
