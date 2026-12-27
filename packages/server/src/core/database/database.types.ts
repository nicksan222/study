import type { DependencyScope } from '#api/protocol';

import type { Transaction } from './strategies/database.strategy.ts';
import type { SnapshotHostOptions, SnapshotStrategy } from './strategies/snapshot.strategy.ts';

export type Work<T> = (tx: Transaction) => T | Promise<T>;

/** Scopes a commit changed, or `external` when another writer changed the file. */
export type ChangeHint = readonly DependencyScope[] | 'external';

export interface RevisionSnapshot {
  readonly generation: string;
  readonly scopes: Readonly<Partial<Record<DependencyScope, bigint>>>;
}

export interface DatabaseLease {
  /** The canonical path the lease protects. */
  readonly path: string;
  release(): Promise<void>;
}

export interface CanonicalPath {
  /** The absolute path the database opens, with a symlinked file resolved to its target. */
  readonly canonical: string;
  /** The parent directory's device and inode plus the file name, equal for every alias. */
  readonly identity: string;
}

export interface DiscoveredSnapshotHost {
  readonly strategy: SnapshotStrategy;
  readonly options: SnapshotHostOptions;
}
