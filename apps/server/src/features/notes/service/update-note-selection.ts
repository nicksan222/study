/** @file Validates and saves selected evidence for a notebook. */

import type { updateNoteSelectionSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { NoteSelectionStore } from '#server/features/notes/store/selection';

import { resolveTargets } from './context.ts';

export function updateNoteSelection(input: typeof updateNoteSelectionSchema.Type) {
  return transaction((tx) => {
    resolveTargets(tx, input.targets);

    return tx.store(NoteSelectionStore).updateSelection(input);
  });
}
