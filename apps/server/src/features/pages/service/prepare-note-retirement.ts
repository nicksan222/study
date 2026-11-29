/** @file Retires page generation requests tied to a note. */

import type { NoteId } from '@study/contracts';
import type { Transaction } from '@study/server';

import { PageTransformsStore } from '#server/features/pages/store/transforms';

export function prepareNoteRetirement(
  tx: Transaction,
  v: { noteId: NoteId; contextIds: readonly string[] }
) {
  return tx.store(PageTransformsStore).retireNoteRequests(v);
}
