/** @file Reads an exact authored version within the caller transaction. */

import type { versionKeySchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { PageVersionsStore } from '#server/features/pages/store/index';

export function versionInTransaction(tx: Transaction, id: (typeof versionKeySchema.Type)['id']) {
  return tx.store(PageVersionsStore).version({ id });
}
