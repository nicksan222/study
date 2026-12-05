/** @file Reads material versions and their availability after history pruning. */

import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import * as s from '#core/database/index';
import { and, desc, eq, lt } from '#core/database/index';

import type { MaterialVersionId } from '../../api/ids.ts';
import type { MaterialVersionsInput } from '../dto/get-material.dto.ts';
import { materialVersionSummarySchema } from '../entities/material.entity.ts';
import * as featureErrors from '../errors.ts';
import { MaterialReadsRepository, required } from './material-reads.repository.ts';

@Injectable()
export class MaterialVersionsRepository {
  constructor(private readonly reads: MaterialReadsRepository) {}

  materialVersion(tx: Transaction, value: { id: MaterialVersionId }) {
    return required(this.reads.readVersion(tx, value.id));
  }

  materialVersions(tx: Transaction, value: MaterialVersionsInput) {
    this.reads.materialRow(tx, value.materialId);

    if (
      value.cursor !== undefined &&
      tx.orm
        .select()
        .from(s.material_versions)
        .where(eq(s.material_versions.id, value.cursor))
        .get()?.material_id !== value.materialId
    )
      throw featureErrors.invalidInput('Invalid version cursor');

    const rows = tx.orm
        .select()
        .from(s.material_versions)
        .where(
          and(
            eq(s.material_versions.material_id, value.materialId),
            value.cursor === undefined ? undefined : lt(s.material_versions.id, value.cursor)
          )
        )
        .orderBy(desc(s.material_versions.id))
        .limit(value.limit + 1)
        .all(),
      page = rows.slice(0, value.limit);

    return {
      items: page.map((v) =>
        materialVersionSummarySchema.parse(
          tx.orm
            .select()
            .from(s.material_history_members)
            .where(eq(s.material_history_members.version_id, v.id))
            .get()
            ? { ...v, instruction: null, language: null, availability: 'unavailable' as const }
            : v
        )
      ),
      nextCursor: rows.length > value.limit ? page.at(-1)!.id : null
    };
  }
}
