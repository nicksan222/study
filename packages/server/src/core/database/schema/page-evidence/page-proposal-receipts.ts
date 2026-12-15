import type { PageVersionId } from '../../../../api/ids.ts';
import { requiredIdReference } from '../../columns.ts';
import { check, defineTable, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { page_versions } from '../pages/page-versions.ts';
import { page_proposals } from './page-proposals.ts';

export const page_proposal_receipts = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'page_proposal_receipts',
  {
    key: text().primaryKey(),
    request_id: text()
      .notNull()
      .references(() => page_proposals.request_id),
    operation: text({ enum: ['apply', 'keep'] }).notNull(),
    intent: text().notNull(),
    outcome: text({ enum: ['applied', 'kept', 'conflict'] }).notNull(),
    current_version_id: requiredIdReference<PageVersionId>(() => page_versions.id),
    result_version_id: integer()
      .$type<PageVersionId>()
      .references(() => page_versions.id)
  },
  (t) => [
    check(
      'page_proposal_receipt',
      sql`json_valid(${t.intent}) AND ((${t.outcome}='conflict' AND ${t.operation}='apply' AND ${t.result_version_id} IS NULL) OR (${t.outcome}='applied' AND ${t.operation}='apply' AND ${t.result_version_id} IS NOT NULL) OR (${t.outcome}='kept' AND ${t.operation}='keep' AND ${t.result_version_id} IS NOT NULL))`
    )
  ]
);

export const pageProposalReceiptsSeeder = defineSeeder(page_proposal_receipts, {
  references: (reference) => ({
    // A conflict against the proposal's published base.
    request: reference.required(page_proposals, {
      request_id: 'request_id',
      current_version_id: 'base_version_id'
    }),
    currentVersion: reference.required(
      page_versions,
      { current_version_id: 'id' },
      { state: 'published' }
    ),
    resultVersion: reference.optional(page_versions, { result_version_id: 'id' })
  }),
  values: () => ({ operation: 'apply' as const, outcome: 'conflict' as const, intent: '{}' })
});
