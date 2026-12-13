/** @file Reads bounded retained dependency links and citation evidence for version exports. */

import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

import type { Transaction } from '#core/database/database.service';
import * as s from '#core/database/index';
import { and, asc, eq, gt } from '#core/database/index';

import type { MaterialVersionId } from '../../api/ids.ts';
import { materialCitationSchema } from '../entities/material-citation.entity.ts';
import * as featureErrors from '../errors.ts';
import { MaterialExactInputsRepository } from '../library/material-exact-inputs.repository.ts';
import { MaterialReadsRepository } from '../library/material-reads.repository.ts';
import { exportBudget } from './codecs/export-budget.codec.ts';

/** Resolves and budgets each citation before retaining it for export. */
@Injectable()
export class MaterialExportRepository {
  constructor(
    private readonly reads: MaterialReadsRepository,
    private readonly evidence: MaterialExactInputsRepository
  ) {}

  async exportCitationSnapshot(
    tx: Transaction,
    { id, budget }: { id: MaterialVersionId; budget: number }
  ) {
    await this.reads.versionRow(tx, id);
    const bytes = exportBudget(budget);
    const result: z.output<typeof materialCitationSchema>[] = [];
    let cursor: bigint | undefined;

    for (;;) {
      const row = await tx.orm
        .select()
        .from(s.material_evidence_citations)
        .where(
          and(
            eq(s.material_evidence_citations.version_id, id),
            cursor === undefined ? undefined : gt(s.material_evidence_citations.marker, cursor)
          )
        )
        .orderBy(asc(s.material_evidence_citations.marker))
        .limit(1)
        .get();

      if (!row) return { citations: result };

      if (result.length >= 10000)
        throw featureErrors.invalidInput('Export citation limit exceeded');

      const citation = await this.evidence.citationValue(tx, row);

      bytes.consume(citation);
      bytes.consume(null); // Reserve at least the array separator overhead.
      result.push(citation);
      cursor = row.marker;
    }
  }
}
