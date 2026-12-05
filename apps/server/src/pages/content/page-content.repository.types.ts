import type { Transaction } from '#core/database/database.service';

export type StoreContext = { orm: Transaction['orm']; now: () => bigint };
