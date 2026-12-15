import type { PageId, PageVersionId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  foreignKey,
  integer,
  primaryKey,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { page_versions } from './page-versions.ts';
import { pages } from './pages.ts';

/** Exact conflict alternatives and idempotent intent belong to one authored page. */
export const page_edit_receipts = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'page_edit_receipts',
  {
    page_id: integer()
      .$type<PageId>()
      .notNull()
      .references(() => pages.id),
    key: text().notNull(),
    operation: text({ enum: ['save', 'restore'] }).notNull(),
    intent: text().notNull(),
    expected_version_id: integer().$type<PageVersionId>().notNull(),
    current_version_id: integer().$type<PageVersionId>().notNull(),
    submitted_version_id: integer().$type<PageVersionId>().notNull(),
    outcome: text({ enum: ['saved', 'conflict'] }).notNull()
  },
  (t) => [
    primaryKey({ columns: [t.page_id, t.key] }),
    uniqueIndex('page_edit_receipts_submitted_unique').on(t.submitted_version_id),
    ...[t.expected_version_id, t.current_version_id, t.submitted_version_id].map((version) =>
      foreignKey({
        columns: [version, t.page_id],
        foreignColumns: [page_versions.id, page_versions.page_id]
      })
    ),
    check(
      'page_edit_receipts_intent_check',
      sql`json_valid(${t.intent}) AND length(${t.key}) BETWEEN 1 AND 200`
    ),
    check(
      'page_edit_receipts_outcome_check',
      sql`${t.operation} IN ('save','restore') AND ${t.outcome} IN ('saved','conflict') AND (${t.outcome} != 'saved' OR ${t.expected_version_id} = ${t.current_version_id})`
    )
  ]
);

export const pageEditReceiptsSeeder = defineSeeder(page_edit_receipts, {
  references: (reference) => ({
    page: reference.required(pages, { page_id: 'id' }),
    expectedVersion: reference.required(page_versions, {
      expected_version_id: 'id',
      page_id: 'page_id'
    }),
    currentVersion: reference.required(page_versions, {
      current_version_id: 'id',
      page_id: 'page_id'
    }),
    submittedVersion: reference.required(
      page_versions,
      { submitted_version_id: 'id', page_id: 'page_id' },
      { claims: true }
    )
  }),
  values: () => ({ key: 'key', intent: '{}' })
});
