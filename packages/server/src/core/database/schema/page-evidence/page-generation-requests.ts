import type { NoteId, PageId, PageVersionId } from '../../../../api/ids.ts';
import { requiredIdReference } from '../../columns.ts';
import { check, defineTable, foreignKey, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { notes } from '../notes/notes.ts';
import { page_versions } from '../pages/page-versions.ts';
import { pages } from '../pages/pages.ts';

export const page_generation_requests = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'page_generation_requests',
  {
    id: text().primaryKey(),
    page_id: requiredIdReference<PageId>(() => pages.id),
    expected_version_id: integer().$type<PageVersionId>(),
    note_id: integer()
      .$type<NoteId>()
      .references(() => notes.id, { onDelete: 'set null' }),
    intent_hash: text().notNull(),
    result_version_id: integer()
      .$type<PageVersionId>()
      .references(() => page_versions.id),
    created_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    foreignKey({
      columns: [t.expected_version_id, t.page_id],
      foreignColumns: [page_versions.id, page_versions.page_id]
    }),
    check('page_generation_hash', sql`length(${t.intent_hash})=64`),
    check(
      'page_creation_result',
      sql`${t.expected_version_id} IS NOT NULL OR ${t.result_version_id} IS NOT NULL`
    )
  ]
);

export const pageGenerationRequestsSeeder = defineSeeder(page_generation_requests, {
  references: (reference) => ({
    resultVersion: reference.optional(page_versions, {
      result_version_id: 'id',
      page_id: 'page_id'
    }),
    expectedVersion: reference.optional(
      page_versions,
      { expected_version_id: 'id', page_id: 'page_id' },
      { state: 'published' }
    ),
    page: reference.required(pages, { page_id: 'id' }),
    note: reference.optional(notes, { note_id: 'id' })
  }),
  oneOf: [['expectedVersion', 'resultVersion']],
  values: () => ({ intent_hash: 'a'.repeat(64) })
});
