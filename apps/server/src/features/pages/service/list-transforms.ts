/** @file Lists transforms tied to a note in the caller transaction. */

import type { NoteId } from '@study/contracts';
import type { Transaction } from '@study/server';

import { PageTransformsStore } from '#server/features/pages/store/transforms';

export function transformsInTransaction(
  tx: Transaction,
  v: { noteId: NoteId; limit: number; before?: string }
) {
  return tx.store(PageTransformsStore).transforms(v);
}
