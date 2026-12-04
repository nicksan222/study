/** @file Reads bounded retained dependency links and citation evidence for version exports. */

import type { z } from 'zod';
import {
  StudyError,
  materialCitationSchema
} from '@study/contracts';
import type { MaterialVersionId } from '@study/contracts';
import * as s from '@study/db';
import { and, asc, eq, gt } from '@study/db';
import { exportBudget } from './codecs/export-budget.codec.ts';
import { bindStore } from './material-store-resources.repository.ts';

import { makeExactInputs } from './material-exact-inputs.repository.ts';
import { makeReads } from './material-reads.repository.ts';

/** Resolves and budgets each citation before retaining it, with a one-Document cache. */
export const MaterialExportCitationsStore = bindStore((resources) => ({
    queries: {
      exportCitationSnapshot: ({ id, budget }: { id: MaterialVersionId; budget: number }) => {
          const reads = makeReads(resources);

          reads.versionRow(id);
          const bytes = exportBudget(budget);
          const { citationValue } = makeExactInputs(resources);
          const result: (z.output<typeof materialCitationSchema>)[] = [];
          let cursor: bigint | undefined;

          for (;;) {
            const row = resources.db.orm
              .select()
              .from(s.material_evidence_citations)
              .where(
                and(
                  eq(s.material_evidence_citations.version_id, id),
                  cursor === undefined
                    ? undefined
                    : gt(s.material_evidence_citations.marker, cursor)
                )
              )
              .orderBy(asc(s.material_evidence_citations.marker))
              .limit(1)
              .get();

            if (!row) return { citations: result };

            if (result.length >= 10000)
              throw new StudyError('invalid_input', 'Export citation limit exceeded');

            const citation = citationValue(row);

            bytes.consume(citation);
            bytes.consume(null); // Reserve at least the array separator overhead.
            result.push(citation);
            cursor = row.marker;
          }
        }
    },
    mutations: {}
  }));
