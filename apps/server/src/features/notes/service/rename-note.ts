/** @file Renames a notebook with a user-supplied title. */

import type { renameNoteInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { NoteStore } from '#server/features/notes/store/index';

export function renameNote(input: typeof renameNoteInputSchema.Type) {
  return transaction((tx) => tx.store(NoteStore).renameNote(input));
}
