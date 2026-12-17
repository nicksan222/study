import type { Transaction } from '#core/database';

export type StoreContext = { tx: Transaction; now: () => bigint };
