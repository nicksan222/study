/** @file Retries a note deletion when its prior execution has settled. */

import type { NoteId } from '@study/contracts';
import { transaction } from '@study/server';

import { NoteDeletionStore } from '#server/features/notes/store/deletion';
import { correlatedExecutions } from '#server/features/workflows/index';

import { emitDeletion } from './deletion.ts';

export function retryNoteDeletion(id: NoteId) {
  return transaction((tx) => {
    const previous = tx.store(NoteDeletionStore).noteDeletion(id);

    const runs = correlatedExecutions(
      tx,
      previous.operationId,
      `${previous.operationId}/${previous.attempt}`
    );

    const pendingTerminal =
      runs.length > 0 &&
      runs.every((run) => run.status === 'completed' || run.status === 'cancelled');

    const result = tx.store(NoteDeletionStore).retry({ noteId: id, pendingTerminal });

    if (result.attempt !== previous.attempt) emitDeletion(tx, result);

    return result;
  });
}
