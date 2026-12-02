/** @file Owns titles within this feature. */

import type { NoteId, publishTitleInputSchema, titleSnapshotInputSchema } from '@study/contracts';
import { publicationAtomic, atomic } from '@study/server';

import { TitleStore } from '#server/features/notes/store/title';

import { requestTitleInTransaction } from './generation-events.ts';

export const noteTitleOperations = {
  titleSnapshot: atomic((tx, input: typeof titleSnapshotInputSchema.Type) =>
    tx.store(TitleStore).titleSnapshot(input)
  ),
  requestTitle: atomic((tx, { noteId }: { noteId: NoteId }) => ({
    requestId: requestTitleInTransaction(tx, noteId),
    noteId
  })),
  publishTitle: publicationAtomic((tx, input: typeof publishTitleInputSchema.Type) => {
    return tx.store(TitleStore).publishTitle(input);
  })
};
