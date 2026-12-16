import type { DependencyScope } from '../../api/protocol.ts';
import type { LiveTransaction } from './transaction-scope.ts';

export type TransactionWork<T> = (tx: Transaction) => T | Promise<T>;

/** A transaction capability expires when its callback settles. */
export interface Transaction {
  readonly orm: LiveTransaction['orm'];
  /** A savepoint whose committed writes also advance `changes`. */
  transaction<T>(changes: readonly DependencyScope[], work: TransactionWork<T>): Promise<T>;
}

export type Tracking = { rolledBackChanges: bigint };
