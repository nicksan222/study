/** @file Reads pages of a version's evidence citations. */

import type * as input from '@study/contracts';
import * as tables from '@study/db';
import { and, asc, eq, gt } from '@study/db';
import type { StoreResources } from '@study/server';

import { makeExactInputs } from './exact-inputs.ts';
import { makeReads } from './reads.ts';

/** Evidence citation rows over one transaction. */
export function makeCitationRows(resources: StoreResources) {
  const { db } = resources;
  const { citationValue } = makeExactInputs(resources);
  const { versionRow } = makeReads(resources);

  return {
    citations(value: typeof input.citationsInputSchema.Type) {
      versionRow(value.id);

      const rows = db.orm
        .select()
        .from(tables.material_evidence_citations)
        .where(
          and(
            eq(tables.material_evidence_citations.version_id, value.id),
            value.cursor === undefined
              ? undefined
              : gt(tables.material_evidence_citations.marker, value.cursor)
          )
        )
        .orderBy(asc(tables.material_evidence_citations.marker))
        .limit(value.limit + 1)
        .all();

      const items = rows.slice(0, value.limit).map(citationValue);

      return { items, nextCursor: rows.length > value.limit ? items.at(-1)!.marker : null };
    }
  };
}
