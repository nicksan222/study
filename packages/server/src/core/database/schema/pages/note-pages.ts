import type { NoteId, PageId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  index,
  integer,
  primaryKey,
  sql,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { notes } from '../notes/notes.ts';
import { pages } from './pages.ts';

export const note_pages = defineTable({ role: 'contributes', entity: 'page' })(
  'note_pages',
  {
    note_id: integer()
      .$type<NoteId>()
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    page_id: integer()
      .$type<PageId>()
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    archived_at: integer().$type<bigint>(),
    position: integer().$type<bigint>().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.note_id, t.page_id] }),
    uniqueIndex('note_pages_position_unique').on(t.note_id, t.position),
    index('note_pages_page_idx').on(t.page_id),
    check(
      'note_pages_position_check',
      sql`typeof(${t.position}) = 'integer' AND ${t.position} >= 0`
    )
  ]
);

export const notePagesSeeder = defineSeeder(note_pages, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' }),
    page: reference.required(pages, { page_id: 'id' })
  })
});
