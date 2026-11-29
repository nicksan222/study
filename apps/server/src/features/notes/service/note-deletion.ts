/** @file Reads the current deletion status for a note. */

import type { NoteId } from '@study/contracts';
import { transaction } from '@study/server';

import { NoteDeletionStore } from '#server/features/notes/store/deletion';

export function noteDeletion(id: NoteId) {
  return transaction((tx) => tx.store(NoteDeletionStore).noteDeletion(id));
}
