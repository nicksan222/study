import type { NoteId, PageVersionId } from '../../../api/ids.ts';
import { check, defineTable, index, integer, sql, text } from '../schema-builder.ts';
import { defineSeeder } from '../seeder.ts';
import { notes } from './notes/notes.ts';
import { page_versions } from './pages/page-versions.ts';

/** Durable authored work intent. Publication receipts live in the authored version owner. */
export const page_transform_requests = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'page_transform_requests',
  {
    id: text().primaryKey(),
    context_request_id: text().notNull(),
    note_id: integer()
      .$type<NoteId>()
      .references(() => notes.id, { onDelete: 'set null' }),
    request: text().notNull(),
    intent_hash: text().notNull(),
    instruction: text().notNull(),
    event_id: text().notNull(),
    cancelled: integer({ mode: 'boolean' }).notNull().default(false),
    error_kind: text(),
    result_version_id: integer()
      .$type<PageVersionId>()
      .references(() => page_versions.id),
    report: text(),
    result_hash: text(),
    created_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    index('page_transform_notes_idx').on(t.note_id, t.id),
    check('page_transform_request_check', sql`json_valid(${t.request})`),
    check('page_transform_report_check', sql`${t.report} IS NULL OR json_valid(${t.report})`)
  ]
);

export const pageTransformRequestsSeeder = defineSeeder(page_transform_requests, {
  references: (reference) => ({
    note: reference.optional(notes, { note_id: 'id' }),
    resultVersion: reference.optional(page_versions, { result_version_id: 'id' })
  }),
  values: () => ({ request: '{}' })
});
