import type { Transaction } from '../../core/database/database.service.ts';

export type StoreContext = { orm: Transaction['orm']; now: () => bigint };
