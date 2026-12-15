import type { PageVersionId } from '../../../../api/ids.ts';
import { validAnchor } from '../../anchor-validity.ts';
import { exactCitationColumns, exactCitationConstraints } from '../../exact-content-input.ts';
import { check, defineTable, integer, sql } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { page_inputs } from './page-inputs.ts';

export const page_citations = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'page_citations',
  {
    version_id: integer().$type<PageVersionId>().notNull(),
    ...exactCitationColumns()
  },
  (t) => [
    ...exactCitationConstraints(t, page_inputs),
    check('page_citations_anchor', validAnchor(t.anchor)),
    check(
      'page_citations_value',
      sql`${t.marker} BETWEEN 1 AND 4294967295 AND length(trim(${t.quote}))>0 AND (${t.target} IS NULL OR json_valid(${t.target}))`
    )
  ]
);

export const pageCitationsSeeder = defineSeeder(page_citations, {
  references: (reference) => ({
    input: reference.required(page_inputs, { input_id: 'id', version_id: 'version_id' })
  }),
  completes: [
    {
      reference: 'input',
      state: 'cited',
      rows: [{ target: JSON.stringify({ blockId: 'line', start: 0, end: 1 }) }]
    }
  ],
  values: () => ({ anchor: JSON.stringify({ type: 'authored' }), quote: 'Quote', target: null })
});
