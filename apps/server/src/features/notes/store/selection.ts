/** @file Reads and writes the material a note has selected as context. */

import type { updateNoteSelectionSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { and, eq, notes } from '@study/db';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

import { makeContextReads } from './context-reads.ts';
import { targetsCodec } from './context-schemas.ts';

/** Note selection row access over one transaction. */
export function makeSelectionRows(resources: StoreResources) {
  const { db } = resources;
  const { note, selection } = makeContextReads(resources);

  return {
    noteSelection: selection,

    /** Replaces the selection when the caller saw its latest revision. */
    updateSelection(input: typeof updateNoteSelectionSchema.Type) {
      const row = note(input.noteId);

      if (row.selection_revision !== input.expectedRevision)
        throw new StudyError('invalid_input', 'Note selection changed');

      db.orm
        .update(notes)
        .set({
          selection_revision: row.selection_revision + 1n,
          selection: Schema.encodeSync(targetsCodec)(input.targets)
        })
        .where(
          and(eq(notes.id, input.noteId), eq(notes.selection_revision, input.expectedRevision))
        )
        .run();

      return selection(input);
    }
  };
}
