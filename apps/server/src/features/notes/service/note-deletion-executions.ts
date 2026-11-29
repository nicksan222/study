/** @file Retires workflow executions correlated with a deleted note. */

import type { NoteId } from '@study/contracts';
import { transaction } from '@study/server';

import { retireCorrelations } from '#server/features/workflows/index';

import { deletionCorrelations, deletionEventTypes } from './deletion.ts';

export function noteDeletionExecutions(id: NoteId) {
  return transaction((tx) =>
    retireCorrelations(tx, deletionCorrelations(tx, id), deletionEventTypes)
  );
}
