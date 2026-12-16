/** @file Validates canonical retained Material payloads and inventories unfinished generation requests for backup preparation. */

import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import { asc, ne } from '#core/database/index';
import * as s from '#core/database/index';
import { parseStored } from '#core/workflows/schema-json.service';

import { materialGenerationPayloadSchema } from '../entities/material-generation.entity.ts';
import { materialVersionDetailSchema } from '../entities/material.entity.ts';
import * as featureErrors from '../errors.ts';
import { MaterialExactInputsRepository } from '../library/material-exact-inputs.repository.ts';
import { MaterialReadsRepository } from '../library/material-reads.repository.ts';
import { retainedMaterialVersion } from '../retirement/material-version-retention.repository.ts';

@Injectable()
export class MaterialBackupRepository {
  constructor(
    private readonly reads: MaterialReadsRepository,
    private readonly evidence: MaterialExactInputsRepository
  ) {}

  async backupValidation(tx: Transaction) {
    const pendingDeletions = tx.orm
      .select({ operationId: s.material_deletions.operation_id })
      .from(s.material_deletions)
      .where(ne(s.material_deletions.status, 'completed'));
    const pendingPrunes = tx.orm
      .select({ operationId: s.material_history_prunes.operation_id })
      .from(s.material_history_prunes)
      .where(ne(s.material_history_prunes.status, 'completed'));

    if (await pendingDeletions.unionAll(pendingPrunes).limit(1).get())
      throw featureErrors.invalidInput('Backup requires completed learning cleanup');

    for (const row of await tx.orm.select().from(s.material_generation_requests).all())
      if (row.payload !== '{}') parseStored(materialGenerationPayloadSchema, row.payload);

    const result = [];
    const versions = await tx.orm
      .select({ id: s.material_versions.id })
      .from(s.material_versions)
      .where(retainedMaterialVersion(tx))
      .orderBy(asc(s.material_versions.id))
      .all();

    for (const { id } of versions) {
      const version = materialVersionDetailSchema.parse(await this.reads.readVersion(tx, id));

      result.push({ inputs: version.inputs, citations: await this.evidence.citations(tx, id) });
    }

    return result;
  }
}
