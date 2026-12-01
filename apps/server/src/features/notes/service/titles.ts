/** @file Owns titles within this feature. */

import type { NoteId, publishTitleInputSchema, titleSnapshotInputSchema } from '@study/contracts';
import { publicationTransaction, atomic } from '@study/server';

import { TitleStore } from '#server/features/notes/store/title';

export function noteTitleOperations() {
  return {
    titleSnapshot: atomic((tx, input: typeof titleSnapshotInputSchema.Type) =>
      tx.store(TitleStore).titleSnapshot(input)
    ),
    requestTitle: atomic((tx, input: { noteId: NoteId }) => {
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
    }),
    publishTitle: (input: typeof publishTitleInputSchema.Type) =>
      publicationTransaction((tx) => {
        return tx.store(TitleStore).publishTitle(input);
      })
  };
}
