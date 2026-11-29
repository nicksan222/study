/** @file Updates note-item archive state together with its source or page link. */

import type { setNoteItemArchivedSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { NoteArchiveStore } from '#server/features/notes/store/archive';
import { archiveNoteInTransaction } from '#server/features/pages/index';
import { archiveNoteInTransaction as archiveSourceNoteInTransaction } from '#server/features/sources/index';

export function setItemArchived(input: typeof setNoteItemArchivedSchema.Type) {
  return transaction((tx) => {
    const archivedAt = tx.store(NoteArchiveStore).setItemArchived(input);

    if (input.target.kind === 'page')
      archiveNoteInTransaction(tx, {
        noteId: input.noteId,
        pageId: input.target.id,
        archivedAt
      });
    else if (input.target.kind === 'source')
      archiveSourceNoteInTransaction(tx, {
        noteId: input.noteId,
        sourceId: input.target.id,
        archivedAt
      });
  });
}
