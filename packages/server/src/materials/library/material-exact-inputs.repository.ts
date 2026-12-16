/** @file Persists learning-owned exact references to independent readable evidence inputs. */

import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

import type { Transaction } from '#core/database/database.service';
/** Learning-owned exact references; canonical bodies stay with Pages and Sources. */
import { contentInputColumns } from '#core/database/exact-content-input';
import { and, asc, eq } from '#core/database/index';
import * as s from '#core/database/index';
import { stringify } from '#core/workflows/schema-json.service';

import type { MaterialVersionId } from '../../api/ids.ts';
import { contentInputKey, contentInputSchema } from '../../api/inputs.ts';
import type { ContentInput } from '../../api/inputs.ts';
import { materialCitationSchema } from '../entities/material-citation.entity.ts';
import * as featureErrors from '../errors.ts';
import type { MaterialInputOwner } from './material-exact-inputs.repository.types.ts';

function materialInputValue(row: typeof s.material_evidence_inputs.$inferSelect): ContentInput {
  const decode = (value: unknown) => contentInputSchema.parse(value);

  if (row.note_context_id !== null) return decode({ kind: 'note', contextId: row.note_context_id });

  if (row.page_version_id !== null) return decode({ kind: 'page', versionId: row.page_version_id });

  return decode({
    kind: 'source',
    sourceId: row.source_id,
    revision: row.source_revision,
    snapshotId: row.source_snapshot_id
  });
}

function ownerFilter(owner: MaterialInputOwner) {
  return owner.kind === 'version'
    ? eq(s.material_evidence_inputs.version_id, owner.id)
    : eq(s.material_evidence_inputs.request_id, owner.id);
}

@Injectable()
export class MaterialExactInputsRepository {
  private async rows(tx: Transaction, owner: MaterialInputOwner) {
    return tx.orm
      .select()
      .from(s.material_evidence_inputs)
      .where(ownerFilter(owner))
      .orderBy(asc(s.material_evidence_inputs.position))
      .all();
  }

  async inputs(tx: Transaction, owner: MaterialInputOwner) {
    return (await this.rows(tx, owner)).map(materialInputValue);
  }

  async insertInputs(
    tx: Transaction,
    owner: MaterialInputOwner,
    references: readonly ContentInput[]
  ) {
    if (new Set(references.map(contentInputKey)).size !== references.length)
      throw featureErrors.invalidInput('Duplicate exact learning inputs');

    for (const [position, input] of references.entries())
      await tx.orm
        .insert(s.material_evidence_inputs)
        .values({
          version_id: owner.kind === 'version' ? owner.id : null,
          request_id: owner.kind === 'request' ? owner.id : null,
          position: BigInt(position),
          ...contentInputColumns(input)
        })
        .run();
  }

  async citationValue(tx: Transaction, row: typeof s.material_evidence_citations.$inferSelect) {
    const reference = await tx.orm
      .select()
      .from(s.material_evidence_inputs)
      .where(
        and(
          eq(s.material_evidence_inputs.id, row.input_id),
          eq(s.material_evidence_inputs.version_id, row.version_id)
        )
      )
      .get();

    if (!reference) throw featureErrors.missingLearningCitationInput();

    return materialCitationSchema.parse({
      marker: row.marker,
      input: materialInputValue(reference),
      anchor: JSON.parse(row.anchor),
      target: row.target === null ? undefined : JSON.parse(row.target),
      quote: row.quote
    });
  }

  async citations(tx: Transaction, versionId: MaterialVersionId) {
    return await Array.fromAsync(
      await tx.orm
        .select()
        .from(s.material_evidence_citations)
        .where(eq(s.material_evidence_citations.version_id, versionId))
        .orderBy(asc(s.material_evidence_citations.marker))
        .all(),
      async (row) => this.citationValue(tx, row)
    );
  }

  async replaceCitations(
    tx: Transaction,
    versionId: MaterialVersionId,
    values: readonly z.output<typeof materialCitationSchema>[]
  ) {
    const references = new Map(
      (await this.rows(tx, { kind: 'version', id: versionId })).map((row) => [
        contentInputKey(materialInputValue(row)),
        row.id
      ])
    );

    if (new Set(values.map((value) => value.marker)).size !== values.length)
      throw featureErrors.invalidInput('Duplicate learning citation markers');

    await tx.orm
      .delete(s.material_evidence_citations)
      .where(eq(s.material_evidence_citations.version_id, versionId))
      .run();

    for (const value of values) {
      const inputId = references.get(contentInputKey(value.input));

      if (inputId === undefined)
        throw featureErrors.invalidInput('Citation is outside exact learning inputs');

      const encoded = JSON.parse(stringify(materialCitationSchema.parse(value)));

      await tx.orm
        .insert(s.material_evidence_citations)
        .values({
          version_id: versionId,
          marker: value.marker,
          input_id: inputId,
          anchor: JSON.stringify(encoded.anchor),
          target: value.target === undefined ? null : JSON.stringify(encoded.target),
          quote: value.quote
        })
        .run();
    }

    return this.citations(tx, versionId);
  }

  async releaseInputs(tx: Transaction, owner: MaterialInputOwner) {
    await tx.orm.delete(s.material_evidence_inputs).where(ownerFilter(owner)).run();
  }
}
