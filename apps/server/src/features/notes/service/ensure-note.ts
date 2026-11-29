/** @file Finds a named notebook or creates it in the requested subject. */

import { StudyError } from '@study/contracts';
import type { createNoteInputSchema } from '@study/contracts';
import { transaction } from '@study/server';
import { Option } from 'effect';

import { NoteStore } from '#server/features/notes/store/index';

/** Exact names are scoped to their subject; retries retain the earliest matching note. */
export const ensureNote = (input: typeof createNoteInputSchema.Type) =>
  transaction((tx) => {
    const title = input.title.trim();

    if (!title || [...title].length > 200)
      throw new StudyError('invalid_input', 'invalid note title');

    const store = tx.store(NoteStore);
    const existing = store.findNotebookByTitle({ ...input, title });

    return Option.getOrElse(existing, () =>
      store.createNote({ ...input, title, titleSource: 'user' })
    );
  });
