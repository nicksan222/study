import type { MaterialVersionId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
import {
  exactContentInputColumns,
  exactContentInputConstraints
} from '../../exact-content-input.ts';
import {
  check,
  defineTable,
  index,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_generation_requests } from '../material-versions/material-generation-requests.ts';
import { material_versions } from '../material-versions/material-versions.ts';
import { page_versions } from '../pages/page-versions.ts';
import { source_extraction_revisions } from '../source-processing/source-extraction-revisions.ts';

export const material_evidence_inputs = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_evidence_inputs',
  {
    id: entityId<bigint>(),
    version_id: integer()
      .$type<MaterialVersionId>()
      .references(() => material_versions.id, { onDelete: 'cascade' }),
    request_id: text().references(() => material_generation_requests.id, { onDelete: 'cascade' }),
    position: integer().$type<bigint>().notNull(),
    ...exactContentInputColumns()
  },
  (t) => [
    uniqueIndex('material_evidence_inputs_version_owner').on(t.id, t.version_id),
    uniqueIndex('material_evidence_inputs_version_position').on(t.version_id, t.position),
    uniqueIndex('material_evidence_inputs_request_position').on(t.request_id, t.position),
    index('material_evidence_inputs_page').on(t.page_version_id),
    index('material_evidence_inputs_source').on(
      t.source_id,
      t.source_revision,
      t.source_snapshot_id
    ),
    ...exactContentInputConstraints(t),
    check(
      'material_evidence_input_owner',
      sql`(${t.version_id} IS NULL)!=(${t.request_id} IS NULL) AND ${t.position}>=0`
    )
  ]
);

export const materialEvidenceInputsSeeder = defineSeeder(material_evidence_inputs, {
  references: (reference) => ({
    // A draft that the evidence grounds.
    version: reference.optional(
      material_versions,
      { version_id: 'id' },
      { values: { kind: 'quiz' } }
    ),
    request: reference.optional(material_generation_requests, { request_id: 'id' }),
    pageVersion: reference.optional(
      page_versions,
      { page_version_id: 'id' },
      { state: 'published' }
    ),
    source: reference.optional(source_extraction_revisions, {
      source_id: 'source_id',
      source_revision: 'revision',
      source_snapshot_id: 'snapshot_id'
    })
  }),
  oneOf: [
    ['version', 'request'],
    ['pageVersion', 'source']
  ]
});
