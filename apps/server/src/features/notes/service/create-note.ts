/** @file Creates a note with a user-supplied title. */

import type { createNoteInputSchema } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { NoteStore } from '#server/features/notes/store/index';

type Input = typeof createNoteInputSchema.Type;

export function createNoteInTransaction(tx: Transaction, input: Input) {
  return tx.store(NoteStore).createNote({ ...input, titleSource: 'user' });
}

export function createNote(input: Input) {
  return transaction((tx) => createNoteInTransaction(tx, input));
}
