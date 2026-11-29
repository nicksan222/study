/** @file Archives or restores a note link to a page. */

import type * as r from '@study/contracts';
import type { Transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function archiveNoteInTransaction(
  tx: Transaction,
  v: typeof r.linkSchema.Type & { archivedAt: bigint | null }
) {
  return tx.store(PagesStore).archiveNote(v);
}
