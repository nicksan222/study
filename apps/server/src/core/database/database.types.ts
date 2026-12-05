import type { DependencyScope } from '../../api/protocol.ts';
import type { DbTransaction } from './db.ts';

/** A synchronous transaction capability; it expires when its callback returns. */
export interface Transaction {
  readonly orm: DbTransaction['orm'];
  /** A savepoint whose committed writes also advance `changes`. */
  transaction<T>(changes: readonly DependencyScope[], work: (tx: Transaction) => T): T;
}

export type Tracking = { rolledBackChanges: bigint };
