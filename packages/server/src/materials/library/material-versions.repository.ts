/** @file Reads material versions and their availability after history pruning. */

import { Injectable } from '@nestjs/common';
import { and, desc, eq, getTableColumns, lt } from 'drizzle-orm';

import type { Transaction } from '#core/database/database.service';
import * as s from '#core/database/index';
import { pageById } from '#core/database/index';

import type { MaterialVersionId } from '../../api/ids.ts';
import type { MaterialVersionsInput } from '../dto/get-material.dto.ts';
import { materialVersionSummarySchema } from '../entities/material.entity.ts';
import * as featureErrors from '../errors.ts';
import { materialResource } from '../support/material-resource.ts';
import { MaterialReadsRepository } from './material-reads.repository.ts';

@Injectable()
export class MaterialVersionsRepository {
  constructor(private readonly reads: MaterialReadsRepository) {}

  async materialVersion(tx: Transaction, value: { id: MaterialVersionId }) {
    return materialResource.of(await this.reads.readVersion(tx, value.id));
  }

  async materialVersions(tx: Transaction, value: MaterialVersionsInput) {
    await this.reads.materialRow(tx, value.materialId);

    if (
      value.cursor !== undefined &&
      (
        await tx
          .select()
          .from(s.material_versions)
          .where(eq(s.material_versions.id, value.cursor))
          .get()
      )?.material_id !== value.materialId
    )
      throw featureErrors.invalidInput('Invalid version cursor');

    const rows = await tx
      .select({
        ...getTableColumns(s.material_versions),
        retiredVersionId: s.material_history_members.version_id
      })
      .from(s.material_versions)
      .leftJoin(
        s.material_history_members,
        eq(s.material_history_members.version_id, s.material_versions.id)
      )
      .where(
        and(
          eq(s.material_versions.material_id, value.materialId),
          value.cursor === undefined ? undefined : lt(s.material_versions.id, value.cursor)
        )
      )
      .orderBy(desc(s.material_versions.id))
      .limit(value.limit + 1)
      .all();
    const { items, next } = pageById(rows, value.limit);

    return {
      items: items.map(({ retiredVersionId, ...version }) =>
        materialVersionSummarySchema.parse(
          retiredVersionId === null
            ? version
            : { ...version, instruction: null, language: null, availability: 'unavailable' }
        )
      ),
      nextCursor: next
    };
  }
}
