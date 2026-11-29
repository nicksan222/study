/** @file Settles a failed note deletion attempt. */

import type { ErrorKind, NoteId } from '@study/contracts';
import { transaction } from '@study/server';

import { NoteDeletionStore } from '#server/features/notes/store/deletion';

export function failNoteDeletion(value: { noteId: NoteId; errorKind: ErrorKind; attempt: number }) {
  return transaction((tx) => tx.store(NoteDeletionStore).settle(value));
}
