/** @file Lists archived items attached to a notebook. */

import type { noteArchiveInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { allArchivedItems } from './archive.ts';

export function archivedItems(input: typeof noteArchiveInputSchema.Type) {
  return transaction((tx) => allArchivedItems(tx, input.noteId));
}
