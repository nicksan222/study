/** @file Owns titles within this feature. */

import type { NoteId, publishTitleInputSchema, renameNoteInputSchema } from '@study/contracts';
import { publicationTransaction, transaction, useStore } from '@study/server';

import { NoteStore } from '#server/features/notes/store/index';
import { TitleStore } from '#server/features/notes/store/title';

export function* noteTitleOperations() {
  const titles = yield* useStore(TitleStore);

  return {
    renameNote: (input: typeof renameNoteInputSchema.Type) =>
      transaction((tx) => tx.store(NoteStore).renameNote(input)),
    titleSnapshot: titles.titleSnapshot,
    requestTitle: (input: { noteId: NoteId }) =>
      transaction((tx) => {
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
