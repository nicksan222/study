import type { NoteId, SourceId } from '../../../../api/ids.ts';
import { check, defineTable, integer, primaryKey, sql, uniqueIndex } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { notes } from '../notes/notes.ts';
import { sources } from '../sources/sources.ts';

export const note_sources = defineTable({ role: 'contributes', entity: 'source' })(
  'note_sources',
  {
    note_id: integer()
      .$type<NoteId>()
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    source_id: integer()
      .$type<SourceId>()
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    archived_at: integer().$type<bigint>(),
    position: integer().$type<bigint>().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.note_id, t.source_id] }),
    uniqueIndex('note_sources_position').on(t.note_id, t.position),
    check('note_sources_position_check', sql`${t.position}>=0`)
  ]
);

export const noteSourcesSeeder = defineSeeder(note_sources, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' }),
    source: reference.required(sources, { source_id: 'id' })
  })
});
