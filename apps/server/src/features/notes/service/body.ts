/** @file Applies notebook availability and mode checks to full-body Markdown operations. */

import type { noteBodyInputSchema, saveNoteBodyInputSchema } from '@study/contracts';
import type { Transaction } from '@study/server';
import { atomic } from '@study/server';

import { NoteStore } from '#server/features/notes/store/index';

import { requireAvailableNote, requireNotebook } from './availability.ts';

function requireNotebookBody(tx: Transaction, { noteId }: typeof noteBodyInputSchema.Type) {
  requireAvailableNote(tx, noteId);
  requireNotebook(tx, noteId);
}

export function saveBodyInTransaction(tx: Transaction, input: typeof saveNoteBodyInputSchema.Type) {
  requireNotebookBody(tx, input);

  return tx.store(NoteStore).saveNoteBody(input);
}

export const noteBodyOperations = {
  body: atomic((tx, input: typeof noteBodyInputSchema.Type) => {
    requireNotebookBody(tx, input);

    return tx.store(NoteStore).noteBody(input);
  }),
  saveBody: atomic(saveBodyInTransaction)
};
