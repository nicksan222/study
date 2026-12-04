/** @file Reads and writes which notes belong to a project. */

import type { NoteId, ProjectNoteInput } from '@study/contracts';
import { and, eq, project_notes } from '@study/db';
import type { StoreResources } from '@study/server';

/** Project membership row access over one transaction. */
export function makeNoteRows({ db }: StoreResources) {
  return {
    noteExists(id: NoteId) {
      return (
        db.orm.query.notes.findFirst({ columns: { id: true }, where: { id } }).sync() !== undefined
      );
    },

    link({ projectId, noteId }: ProjectNoteInput) {
      db.orm
        .insert(project_notes)
        .values({ project_id: projectId, note_id: noteId })
        .onConflictDoNothing()
        .run();
    },

    unlink({ projectId, noteId }: ProjectNoteInput) {
      db.orm
        .delete(project_notes)
        .where(and(eq(project_notes.project_id, projectId), eq(project_notes.note_id, noteId)))
        .run();
    }
  };
}
