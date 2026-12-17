import type { Transaction } from '#core/database/database.service';

export type StoreContext = { tx: Transaction; now: () => bigint };
