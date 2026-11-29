/** @file Captures the note versions needed to generate a title. */

import type { NoteId } from '@study/contracts';
import { transaction } from '@study/server';

import { TitleStore } from '#server/features/notes/store/title';

export function requestTitle(input: { noteId: NoteId }) {
  return transaction((tx) => {
    const requestId = crypto.randomUUID();

    const snapshot = tx.store(TitleStore).captureTitle({ ...input, requestId });

    tx.emit({
      type: 'NoteTitleRequested',
      eventId: crypto.randomUUID(),
      causationId: null,
      correlationId: requestId,
      inputVersion: 1,
      depth: 0,
      ...snapshot
    });

    return { requestId, noteId: input.noteId };
  });
}
