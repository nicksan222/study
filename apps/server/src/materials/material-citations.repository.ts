/** @file Builds materials citations queries and mutations with bound store resources. */

import type { z } from 'zod';
import * as input from '@study/contracts';
import * as tables from '@study/db';
import { and, asc, eq, gt } from '@study/db';
import type { StoreResources } from './material-store-resources.repository.ts';

import { makeExactInputs } from './material-exact-inputs.repository.ts';
import { makeReads } from './material-reads.repository.ts';

export function makeMaterialCitationsStore(resources: StoreResources) {
  const { db } = resources;
  const { citationValue } = makeExactInputs(resources);
  const { versionRow } = makeReads(resources);

  return {
    queries: {
      citations: (value: z.output<typeof input.citationsInputSchema>) => {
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
    },
    mutations: {}
  };
}
