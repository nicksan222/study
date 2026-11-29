/** @file Reads the active Markdown body of an available notebook. */

import type { noteBodyInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import type { Transaction } from '@study/server';
import { transaction } from '@study/server';

import { NoteBodyStore } from '#server/features/notes/store/body';
import { NotebookStore } from '#server/features/notes/store/notebooks';

import { requireAvailableNote } from './availability.ts';

export function requireNotebook(tx: Transaction, { noteId }: typeof noteBodyInputSchema.Type) {
  requireAvailableNote(tx, noteId);

  if (!tx.store(NotebookStore).notebook(noteId))
    throw new StudyError('not_found', 'Notebook note not found');
}

export function body(input: typeof noteBodyInputSchema.Type) {
  return transaction((tx) => {
    requireNotebook(tx, input);

    return tx.store(NoteBodyStore).body(input);
  });
}
