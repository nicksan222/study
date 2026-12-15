import type { PageVersionId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
import { check, defineTable, foreignKey, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { page_versions } from '../pages/page-versions.ts';
import { page_citations } from './page-citations.ts';
import { page_inputs } from './page-inputs.ts';

/** User judgments belong to one exact declared citation; never inferred verification. */

export const page_citation_assessments = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'page_citation_assessments',
  {
    id: entityId<bigint>(),
    version_id: integer().$type<PageVersionId>().notNull(),
    marker: integer().$type<bigint>().notNull(),
    payload: text().notNull()
  },
  (t) => [
    foreignKey({
      columns: [t.version_id, t.marker],
      foreignColumns: [page_citations.version_id, page_citations.marker]
    }),
    check('page_assessment_payload', sql`json_valid(${t.payload})`)
  ]
);

export const pageCitationAssessmentsSeeder = defineSeeder(page_citation_assessments, {
  references: (reference) => ({
    version: reference.required(page_versions, {}, { state: 'cited' }),
    // Rows that completed the version take its state.
    citation: reference.required(
      page_citations,
      { version_id: 'version_id', marker: 'marker' },
      { state: 'cited' }
    ),
    input: reference.required(page_inputs, {}, { state: 'cited' })
  }),
  align: ({ version, citation }) => ({
    citation: version && { version_id: version.id },
    input: citation && { id: citation.input_id }
  }),
  // The user's judgment repeats the exact citation it assesses.
  values: ({ version, citation, input }) => {
    const target = JSON.parse(citation.target ?? '{}');
    const evidence = { kind: 'page', versionId: String(input.page_version_id) };

    return {
      payload: JSON.stringify({
        independentVerification: false,
        suppliedBy: 'user',
        note: 'Note',
        judgment: 'supports',
        marker: Number(citation.marker),
        claim: {
          pageId: String(version.page_id),
          range: {
            versionId: String(version.id),
            snapshotId: String(version.content_snapshot_id),
            blockId: target.blockId,
            start: 0,
            end: 1
          }
        },
        citation: {
          marker: Number(citation.marker),
          quote: citation.quote,
          target,
          anchor: JSON.parse(citation.anchor),
          input: evidence
        },
        evidenceRange: target,
        evidence
      })
    };
  }
});
