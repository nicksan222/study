/** @file Owns titles within this feature. */

import type { NoteId, publishTitleInputSchema, titleSnapshotInputSchema } from '@study/contracts';
import { publicationAtomic, atomic } from '@study/server';

import { NoteStore } from '#server/features/notes/store/index';

import { requestTitleInTransaction } from './generation-events.ts';

export const noteTitleOperations = {
  titleSnapshot: atomic((tx, input: typeof titleSnapshotInputSchema.Type) =>
    tx.store(NoteStore).titleSnapshot(input)
  ),
  requestTitle: atomic((tx, { noteId }: { noteId: NoteId }) => ({
    requestId: requestTitleInTransaction(tx, noteId),
    noteId
  })),
  publishTitle: publicationAtomic((tx, input: typeof publishTitleInputSchema.Type) => {
    return tx.store(NoteStore).publishTitle(input);
  })
};
