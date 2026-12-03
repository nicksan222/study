/** @file Owns availability within this feature. */

import type { NoteId } from '@study/contracts';
import { NoteMode, StudyError } from '@study/contracts';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import { NoteModeStore } from '#server/features/notes/store/assistant';
import { NoteDeletionStore } from '#server/features/notes/store/deletion';
import { NoteStore } from '#server/features/notes/store/index';

export function requireAvailableNote(tx: Transaction, noteId: NoteId) {
  tx.store(NoteStore).note(noteId);

  if (Option.isSome(tx.store(NoteDeletionStore).findNoteDeletion(noteId)))
    throw new StudyError('not_found', 'Note is unavailable');
}

/** Notebook-only paths reject Assistant chats with the same error as a missing note. */
export function requireNotebook(tx: Transaction, noteId: NoteId) {
  if (tx.store(NoteModeStore).noteMode(noteId) !== NoteMode.Notebook)
    throw new StudyError('not_found', 'Notebook note not found');
}
