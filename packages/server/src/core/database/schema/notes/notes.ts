import type { NoteId } from '../../../../api/ids.ts';
import { noteModes } from '../../../../notes/entities/note-mode.entity.ts';
import { entityId } from '../../columns.ts';
import { check, defineTable, integer, sql, text, uniqueIndex } from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { codes_title_source } from '../codes/codes-title-source.ts';

export const notes = defineTable({
  role: 'entity',
  projection: 'feature',
  kind: 'note',
  description: 'Notes and their titles',
  textColumns: ['title']
})(
  'notes',
  {
    id: entityId<NoteId>(),
    title: text().notNull(),
    mode: text({ enum: noteModes }).notNull().default('notebook'),
    assistant_for_note_id: integer()
      .$type<NoteId>()
      .references((): AnySQLiteColumn => notes.id, { onDelete: 'cascade' }),
    archived_at: integer().$type<bigint>(),
    selection_revision: integer().$type<bigint>().notNull().default(0n),
    selection: text().notNull().default('[]'),
    context_revision: integer().$type<bigint>().notNull().default(0n),
    title_source: text({ enum: codes_title_source.code.enumValues })
      .notNull()
      .references((): AnySQLiteColumn => codes_title_source.code, {
        onDelete: 'no action'
      }),
    created_at: integer().$type<bigint>().notNull(),
    updated_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    check('notes_check_1', sql`length(trim(title)) > 0 AND length(title) <= 200`),
    uniqueIndex('notes_assistant_for_note_unique').on(t.assistant_for_note_id)
  ]
);

export const notesSeeder = defineSeeder(notes, {
  references: (reference) => ({
    assistantForNote: reference.optional(notes, { assistant_for_note_id: 'id' })
  })
});
