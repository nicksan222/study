/** @file Owns archive operations within this feature. */

import type {
  ArchivedNoteItem,
  noteArchiveInputSchema,
  setNoteItemArchivedSchema
} from '@study/contracts';
import { atomic } from '@study/server';

import { NoteArchiveStore } from '#server/features/notes/store/archive';
import { Pages } from '#server/features/pages/index';
import { Sources } from '#server/features/sources/index';

export const noteArchiveOperations = {
  /** Iterates bounded archive reads within one SQLite snapshot; no archived item is hidden by a cap. */
  archivedItems: atomic((tx, { noteId }: typeof noteArchiveInputSchema.Type) => {
    const items: ArchivedNoteItem[] = [];
    const limit = 100;

    for (let offset = 0; ; offset += limit) {
      const page = tx.store(NoteArchiveStore).archivedItems({ noteId, limit, offset });

      items.push(...page);

      if (page.length < limit) return items;
    }
  }),
  setItemArchived: atomic((tx, input: typeof setNoteItemArchivedSchema.Type) => {
    const archivedAt = tx.store(NoteArchiveStore).setItemArchived(input);

    if (input.target.kind === 'page')
      Pages.archiveNoteInTransaction(tx, {
        noteId: input.noteId,
        pageId: input.target.id,
        archivedAt
      });
    else if (input.target.kind === 'source')
      Sources.archiveNoteInTransaction(tx, {
        noteId: input.noteId,
        sourceId: input.target.id,
        archivedAt
      });
  })
};
