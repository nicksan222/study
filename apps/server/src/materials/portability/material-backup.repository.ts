/** @file Validates canonical retained Material payloads and inventories unfinished generation requests for backup preparation. */

import { Injectable } from '@nestjs/common';
import { materialVersionDetailSchema, materialGenerationPayloadSchema } from '@study/contracts';

import type { Transaction } from '../../core/database/database.service.ts';
import { sql } from '../../core/database/index.ts';
import * as s from '../../core/database/index.ts';
import { parseStored } from '../../core/workflows/schema-json.service.ts';
import * as featureErrors from '../errors.ts';
import { MaterialExactInputsRepository } from '../library/material-exact-inputs.repository.ts';
import { MaterialReadsRepository } from '../library/material-reads.repository.ts';

@Injectable()
export class MaterialBackupRepository {
  constructor(
    private readonly reads: MaterialReadsRepository,
    private readonly evidence: MaterialExactInputsRepository
  ) {}

  backupValidation(tx: Transaction) {
    if (
      tx.orm.get(
        sql`SELECT 1 FROM material_deletions WHERE status!='completed' UNION ALL SELECT 1 FROM material_history_prunes WHERE status!='completed' LIMIT 1`
      )
    )
      throw featureErrors.invalidInput('Backup requires completed learning cleanup');

    for (const row of tx.orm.select().from(s.material_generation_requests).all())
      if (row.payload !== '{}') parseStored(materialGenerationPayloadSchema, row.payload);

    const result = [];

    for (const row of tx.orm.select().from(s.material_versions).all()) {
      if (
        tx.orm.get(
          sql`SELECT 1 FROM material_deletion_members WHERE material_id=${row.material_id} UNION ALL SELECT 1 FROM material_history_members WHERE version_id=${row.id} LIMIT 1`
        )
      )
        continue;

      const version = materialVersionDetailSchema.parse(this.reads.readVersion(tx, row.id));

      result.push({ inputs: version.inputs, citations: this.evidence.citations(tx, row.id) });
    }

    return result;
  }
}
