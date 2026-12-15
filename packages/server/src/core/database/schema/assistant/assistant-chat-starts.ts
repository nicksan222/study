import type { NoteId } from '../../../../api/ids.ts';
import { defineTable, integer, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { notes } from '../notes/notes.ts';

export const assistant_chat_starts = defineTable({
  role: 'internal',
  reason: 'Idempotent private Assistant chat creation is not searchable content.'
})('assistant_chat_starts', {
  key: text().primaryKey(),
  note_id: integer()
    .$type<NoteId>()
    .notNull()
    .unique()
    .references(() => notes.id, { onDelete: 'cascade' })
});

export const assistantChatStartsSeeder = defineSeeder(assistant_chat_starts, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' })
  })
});
