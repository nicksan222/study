import type { MaterialVersionId } from '../../../../api/ids.ts';
import { exactCitationColumns, exactCitationConstraints } from '../../exact-content-input.ts';
import { check, defineTable, integer, sql } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_evidence_inputs } from './material-evidence-inputs.ts';

export const material_evidence_citations = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_evidence_citations',
  {
    version_id: integer().$type<MaterialVersionId>().notNull(),
    ...exactCitationColumns()
  },
  (t) => [
    ...exactCitationConstraints(t, material_evidence_inputs, true),
    check(
      'material_evidence_citation_value',
      sql`${t.marker} BETWEEN 1 AND 4294967295 AND json_valid(${t.anchor}) AND (${t.target} IS NULL OR json_valid(${t.target})) AND length(${t.quote})>0`
    )
  ]
);

export const materialEvidenceCitationsSeeder = defineSeeder(material_evidence_citations, {
  references: (reference) => ({
    input: reference.required(material_evidence_inputs, {
      input_id: 'id',
      version_id: 'version_id'
    })
  }),
  values: () => ({ anchor: JSON.stringify({ type: 'authored' }), quote: 'Quote' })
});
