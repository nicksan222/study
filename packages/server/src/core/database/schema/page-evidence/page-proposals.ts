import type { PageVersionId } from '../../../../api/ids.ts';
import { requiredIdReference } from '../../columns.ts';
import { defineTable, integer, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { page_versions } from '../pages/page-versions.ts';
import { page_generation_requests } from './page-generation-requests.ts';

export const page_proposals = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})('page_proposals', {
  request_id: text()
    .primaryKey()
    .references(() => page_generation_requests.id),
  base_version_id: requiredIdReference<PageVersionId>(() => page_versions.id),
  proposed_version_id: integer()
    .$type<PageVersionId>()
    .notNull()
    .unique()
    .references(() => page_versions.id)
});

export const pageProposalsSeeder = defineSeeder(page_proposals, {
  references: (reference) => ({
    // The version the request expected, and an agent's draft of the same page.
    request: reference.required(page_generation_requests, {
      request_id: 'id',
      base_version_id: 'expected_version_id'
    }),
    baseVersion: reference.required(
      page_versions,
      { base_version_id: 'id' },
      { state: 'published' }
    ),
    proposedVersion: reference.required(
      page_versions,
      { proposed_version_id: 'id' },
      { claims: true, values: { creator: 'agent', operation: 'generate' } }
    )
  }),
  align: ({ baseVersion }) => ({
    proposedVersion: baseVersion && { page_id: baseVersion.page_id }
  })
});
