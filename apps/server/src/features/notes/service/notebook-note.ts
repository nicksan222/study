/** @file Looks up only notes in notebook mode. */

import { StudyError } from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { transaction } from '@study/server';

import { NoteStore } from '#server/features/notes/store/index';
import { NotebookStore } from '#server/features/notes/store/notebooks';

/** Agent notebook tools cannot inspect or mutate private Assistant notes. */
export const notebookNote = (id: NoteId) =>
  transaction((tx) => {
    if (!tx.store(NotebookStore).notebook(id))
      throw new StudyError('not_found', 'Notebook note not found');

    return tx.store(NoteStore).note(id);
  });
