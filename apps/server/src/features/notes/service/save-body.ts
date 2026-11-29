/** @file Saves the next Markdown body version for an available notebook. */

import type { saveNoteBodyInputSchema } from '@study/contracts';
import type { Transaction } from '@study/server';
import { transaction } from '@study/server';

import { NoteBodyStore } from '#server/features/notes/store/body';

import { requireNotebook } from './body.ts';

export function saveBodyInTransaction(tx: Transaction, input: typeof saveNoteBodyInputSchema.Type) {
  requireNotebook(tx, input);

  return tx.store(NoteBodyStore).saveBody(input);
}

export function saveBody(input: typeof saveNoteBodyInputSchema.Type) {
  return transaction((tx) => saveBodyInTransaction(tx, input));
}
