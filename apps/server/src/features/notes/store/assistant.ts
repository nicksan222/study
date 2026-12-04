/** @file Reads note modes and binds Assistant chats to the notes they belong to. */

import type { NoteId } from '@study/contracts';
import { NoteMode, StudyError } from '@study/contracts';
import { eq, notes } from '@study/db';
import type { StoreResources } from '@study/server';

/** A scoped chat is a child note, so deleting its notebook also deletes the private chat. */
export function makeNoteModeRows({ db }: StoreResources) {
  return {
    noteMode(id: NoteId) {
      const row = db.orm.query.notes.findFirst({ columns: { mode: true }, where: { id } }).sync();

      if (!row) throw new StudyError('not_found', 'noteMode not found');

      return row.mode;
    },

    findAssistantNote() {
      return db.orm.query.notes
        .findFirst({
          columns: { id: true },
          where: { mode: NoteMode.Assistant, assistant_for_note_id: { isNull: true } },
          orderBy: { id: 'desc' }
        })
        .sync()?.id;
    },

    findNoteAssistant(id: NoteId) {
      return db.orm.query.notes
        .findFirst({ columns: { id: true }, where: { assistant_for_note_id: id } })
        .sync()?.id;
    },

    findAssistantScope(id: NoteId) {
      return (
        db.orm.query.notes
          .findFirst({ columns: { assistant_for_note_id: true }, where: { id } })
          .sync()?.assistant_for_note_id ?? undefined
      );
    },

    bindAssistant({ chatId, noteId }: { chatId: NoteId; noteId: NoteId }) {
      db.orm.update(notes).set({ assistant_for_note_id: noteId }).where(eq(notes.id, chatId)).run();
    }
  };
}
