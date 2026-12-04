/** @file Owns deletion within this feature. */

import type { NoteId, noteDeletionSchema } from '@study/contracts';
import { publicationAtomic, atomic } from '@study/server';
import type { Transaction } from '@study/server';

import type { SettleNoteDeletionInput } from '#server/features/notes/store/deletion';
import { ConversationStore, NoteStore } from '#server/features/notes/store/index';
import { Pages } from '#server/features/pages/index';
import { Workflows } from '#server/features/workflows/index';

function deletionCorrelations(tx: Transaction, id: NoteId) {
  return tx.store(NoteStore).deletionCorrelation(id).correlations;
}

function emitDeletion(tx: Transaction, value: typeof noteDeletionSchema.Type) {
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

const deletionEventTypes = [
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

export const noteDeletionOperations = {
  noteDeletionExecutions: atomic((tx, id: NoteId) =>
    Workflows.retireCorrelations(tx, deletionCorrelations(tx, id), deletionEventTypes)
  ),
  noteDeletion: atomic((tx, id: NoteId) => tx.store(NoteStore).noteDeletion(id)),
  retryNoteDeletion: atomic((tx, id: NoteId) => {
    const previous = tx.store(NoteStore).noteDeletion(id);

    const result = tx.store(NoteStore).retryNoteDeletion({
      noteId: id,
      pendingTerminal: Workflows.attemptTerminal(tx, previous.operationId, previous.attempt)
    });

    if (result.attempt !== previous.attempt) emitDeletion(tx, result);

    return result;
  }),
  finishNoteDeletion: publicationAtomic((tx, value: { noteId: NoteId; attempt: number }) => {
    const status = tx.store(NoteStore).noteDeletion(value.noteId);

    if (status.status === 'completed' || status.attempt !== value.attempt) return status;

    Workflows.scrubRetiredCorrelations(tx, deletionCorrelations(tx, value.noteId));

    return tx.store(NoteStore).settleNoteDeletion({ ...value, errorKind: null });
  }),
  failNoteDeletion: atomic((tx, input: SettleNoteDeletionInput) =>
    tx.store(NoteStore).settleNoteDeletion(input)
  ),
  deleteNote: atomic((tx, id: NoteId) => {
    const existing = tx.store(NoteStore).findNoteDeletion(id);

    if (existing !== undefined) return existing;

    const child = tx.store(ConversationStore).findNoteAssistant(id);
    const ownership = (child === undefined ? [id] : [id, child]).map((noteId) =>
      tx.store(NoteStore).deletionOwnership(noteId)
    );
    const owned = {
      contextIds: ownership.flatMap((value) => value.contextIds),
      correlations: ownership.flatMap((value) => value.correlations)
    };

    const status = tx
      .store(NoteStore)
      .acceptNoteDeletion({ noteId: id, operationId: crypto.randomUUID() });

    const generations = Pages.prepareNoteRetirement(tx, {
      noteId: id,
      contextIds: owned.contextIds
    });

    tx.store(NoteStore).retainCorrelations({
      noteId: id,
      correlations: [...owned.correlations, ...generations]
    });

    Workflows.retireCorrelations(tx, [...owned.correlations, ...generations], deletionEventTypes);
    tx.store(NoteStore).retireCaptures(owned.contextIds);
    tx.store(NoteStore).removeNote(id);
    emitDeletion(tx, status);

    return status;
  })
};
