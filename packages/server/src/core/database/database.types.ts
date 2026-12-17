import type { DependencyScope } from '../../api/protocol.ts';
import type { LiveTransaction } from './transaction-scope.ts';

export type TransactionWork<T> = (tx: Transaction) => T | Promise<T>;

/** A transaction capability expires when its callback settles. */
export interface Transaction {
  readonly orm: LiveTransaction['orm'];
  /** The device this open of the library runs workflow work as. */
  readonly device: string;
  /** A savepoint whose committed writes also advance `changes`. */
  transaction<T>(changes: readonly DependencyScope[], work: TransactionWork<T>): Promise<T>;
}

export type Tracking = { rolledBackChanges: bigint };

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
