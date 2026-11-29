/** @file Scrubs retired correlations and settles an owned deletion attempt. */

import type { NoteId } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { NoteDeletionStore } from '#server/features/notes/store/deletion';
import { scrubRetiredCorrelations } from '#server/features/workflows/index';

import { deletionCorrelations } from './deletion.ts';

export function finishNoteDeletion(value: { noteId: NoteId; attempt: number }) {
  return publicationTransaction((tx) => {
    const status = tx.store(NoteDeletionStore).noteDeletion(value.noteId);

    if (status.status === 'completed' || status.attempt !== value.attempt) return status;

    scrubRetiredCorrelations(tx, deletionCorrelations(tx, value.noteId));

    return tx.store(NoteDeletionStore).settle({ ...value, errorKind: null });
  });
}
