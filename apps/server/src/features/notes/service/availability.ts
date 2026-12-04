/** @file Owns availability within this feature. */

import type { NoteId } from '@study/contracts';
import { NoteMode, StudyError } from '@study/contracts';
import type { Transaction } from '@study/server';

import { ConversationStore, NoteStore } from '#server/features/notes/store/index';

export function requireAvailableNote(tx: Transaction, noteId: NoteId) {
  const store = tx.store(NoteStore);

  store.note(noteId);

  if (store.findNoteDeletion(noteId) !== undefined)
    throw new StudyError('not_found', 'Note is unavailable');
}

/** Notebook-only paths reject Assistant chats with the same error as a missing note. */
export function requireNotebook(tx: Transaction, noteId: NoteId) {
  if (tx.store(ConversationStore).noteMode(noteId) !== NoteMode.Notebook)
    throw new StudyError('not_found', 'Notebook note not found');
}
