/** @file Owns deletion within this feature. */

import type { NoteId, noteDeletionSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { NoteDeletionCorrelationStore } from '#server/features/notes/store/deletion';

export function deletionCorrelations(tx: Transaction, id: NoteId) {
  return tx.store(NoteDeletionCorrelationStore).deletionCorrelation(id).correlations;
}

export function emitDeletion(tx: Transaction, value: typeof noteDeletionSchema.Type) {
  tx.emit({
    type: 'NoteDeletionRequested',
    eventId: `${value.operationId}/${value.attempt}`,
    causationId: null,
    correlationId: value.operationId,
    inputVersion: 1,
    depth: 0,
    noteId: value.noteId,
    attempt: value.attempt
  });
}

/** Source extraction and MaterialPublished notifications have independent library ownership. */
export const deletionEventTypes = [
  'PageGenerationRequested',
  'PageGenerationFailed',
  'PagePublished',
  'NoteGenerationRequested',
  'NoteTitleRequested',
  'NoteSectionTitleRequested',
  'TransformSuggestionRequested',
  'NoteQuestionRequested',
  'RecordingPostRequested',
  'MaterialGenerationRequested',
  'MaterialGenerationFailed'
] as const;
