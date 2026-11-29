/** @file Accepts note deletion and retires its owned evidence and generation work. */

import type { NoteId } from '@study/contracts';
import { transaction } from '@study/server';
import { Option } from 'effect';

import { NoteAssistantStore } from '#server/features/notes/store/assistant';
import {
  NoteDeletionOwnershipStore,
  NoteDeletionStore
} from '#server/features/notes/store/deletion';
import { prepareNoteRetirement } from '#server/features/pages/index';
import { retireCorrelations } from '#server/features/workflows/index';

import { deletionEventTypes, emitDeletion } from './deletion.ts';

export function deleteNote(id: NoteId) {
  return transaction((tx) => {
    const existing = tx.store(NoteDeletionStore).findNoteDeletion(id);

    if (Option.isSome(existing)) return existing.value;

    const child = tx.store(NoteAssistantStore).findNoteAssistant(id);
    const ownership = (Option.isSome(child) ? [id, child.value] : [id]).map((noteId) =>
      tx.store(NoteDeletionOwnershipStore).deletionOwnership(noteId)
    );
    const owned = {
      contextIds: ownership.flatMap((value) => value.contextIds),
      correlations: ownership.flatMap((value) => value.correlations)
    };

    const status = tx
      .store(NoteDeletionStore)
      .accept({ noteId: id, operationId: crypto.randomUUID() });

    const generations = prepareNoteRetirement(tx, {
      noteId: id,
      contextIds: owned.contextIds
    });

    tx.store(NoteDeletionStore).retainCorrelations({
      noteId: id,
      correlations: [...owned.correlations, ...generations]
    });

    retireCorrelations(tx, [...owned.correlations, ...generations], deletionEventTypes);
    tx.store(NoteDeletionStore).retireCaptures(owned.contextIds);
    tx.store(NoteDeletionStore).removeNote(id);
    emitDeletion(tx, status);

    return status;
  });
}
