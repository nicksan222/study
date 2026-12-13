/** @file Reads and replaces citations for exact material versions. */

import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import * as tables from '#core/database/index';
import { and, asc, eq, gt } from '#core/database/index';

import type { SetMaterialCitationsInput } from '../dto/create-material.dto.ts';
import type { MaterialCitationsInput } from '../dto/get-material.dto.ts';
import { MaterialExactInputsRepository } from './material-exact-inputs.repository.ts';
import { MaterialReadsRepository } from './material-reads.repository.ts';

@Injectable()
export class MaterialCitationsRepository {
  constructor(
    private readonly exact: MaterialExactInputsRepository,
    private readonly reads: MaterialReadsRepository
  ) {}

  async setCitations(tx: Transaction, value: SetMaterialCitationsInput) {
    await this.reads.versionRow(tx, value.id, true);

    return this.exact.replaceCitations(tx, value.id, value.citations);
  }

  async citations(tx: Transaction, value: MaterialCitationsInput) {
    await this.reads.versionRow(tx, value.id);

    const rows = await tx.orm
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

    const items = await Array.fromAsync(rows.slice(0, value.limit), async (row) =>
      this.exact.citationValue(tx, row)
    );

    return { items, nextCursor: rows.length > value.limit ? items.at(-1)!.marker : null };
  }
}
