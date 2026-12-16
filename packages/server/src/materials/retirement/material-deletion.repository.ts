/** @file Material deletion owns exact scope, barriers and content retirement; native Workflow owns execution. */

import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

import { Clock } from '#core/clock/clock.service';
import type { Transaction } from '#core/database/database.service';
import { and, eq, inArray, ne, sql } from '#core/database/index';
import * as s from '#core/database/index';
import { jsonDigest, parseStored } from '#core/workflows/schema-json.service';

import { errorKindSchema } from '../../api/errors.ts';
import type { ErrorKind } from '../../api/errors.ts';
import { materialIdSchema } from '../../api/ids.ts';
import type { MaterialId } from '../../api/ids.ts';
import type { requestMaterialDeletionSchema } from '../dto/delete-material.dto.ts';
import * as featureErrors from '../errors.ts';
import { MaterialContentRepository } from '../library/material-content.repository.ts';

@Injectable()
export class MaterialDeletionRepository {
  constructor(
    private readonly clock: Clock,
    private readonly content: MaterialContentRepository
  ) {}

  private async member(tx: Transaction, id: MaterialId) {
    return tx.orm
      .select()
      .from(s.material_deletion_members)
      .where(eq(s.material_deletion_members.material_id, id))
      .get();
  }

  async materialDeletion(tx: Transaction, id: MaterialId) {
    const member = await this.member(tx, id);
    const row = await tx.orm
      .select()
      .from(s.material_deletions)
      .where(eq(s.material_deletions.material_id, member?.deletion_id ?? id))
      .get();

    if (!row) throw featureErrors.missingMaterialDeletion();

    return {
      materialId: row.material_id,
      operationId: row.operation_id,
      materialIds: parseStored(materialIdSchema.array(), row.selection),
      status: row.status,
      phase: row.phase,
      attempt: Number(row.attempt),
      errorKind: row.error_kind === null ? null : errorKindSchema.parse(row.error_kind),
      completedAt: row.completed_at
    };
  }

  private async replayScope(tx: Transaction, id: MaterialId) {
    const prior = await this.materialDeletion(tx, id);

    if (prior.materialId !== id || prior.materialIds.length !== 1 || prior.materialIds[0] !== id)
      throw featureErrors.invalidInput('Overlapping deletion has a different scope');

    return prior;
  }

  async materialDeletionPreview(tx: Transaction, id: MaterialId) {
    if (!(await tx.orm.select().from(s.materials).where(eq(s.materials.id, id)).get()))
      throw featureErrors.materialUnavailable();

    if (await this.member(tx, id))
      throw featureErrors.invalidInput('Material deletion already accepted');

    const versions = await tx.orm
      .select()
      .from(s.material_versions)
      .where(eq(s.material_versions.material_id, id))
      .all();
    const memberships = await tx.orm
      .select()
      .from(s.note_materials)
      .where(eq(s.note_materials.material_id, id))
      .all();
    const value = {
      materialId: id,
      versionIds: versions.map((version) => version.id),
      noteIds: memberships.map((link) => link.note_id),
      privateRequestIds: [
        ...new Set(
          versions.flatMap((version) =>
            version.generation_request_id === null ? [] : [version.generation_request_id]
          )
        )
      ]
    };

    return { ...value, token: jsonDigest({ value, versions }) };
  }

  async findMaterialDeletion(tx: Transaction, id: MaterialId) {
    return (await this.member(tx, id)) ? await this.materialDeletion(tx, id) : undefined;
  }

  async accept(
    tx: Transaction,
    input: z.output<typeof requestMaterialDeletionSchema> & { operationId: string }
  ) {
    if (await this.member(tx, input.materialId)) return this.replayScope(tx, input.materialId);

    if (
      await tx.orm
        .select()
        .from(s.material_history_prunes)
        .where(
          and(
            eq(s.material_history_prunes.material_id, input.materialId),
            ne(s.material_history_prunes.status, 'completed')
          )
        )
        .get()
    )
      throw featureErrors.invalidInput('Material history cleanup is pending');

    const current = await this.materialDeletionPreview(tx, input.materialId);

    if (current.token !== input.token) throw featureErrors.invalidInput('Deletion preview changed');

    await tx.orm
      .insert(s.material_deletions)
      .values({
        material_id: input.materialId,
        operation_id: input.operationId,
        selection: JSON.stringify([String(input.materialId)]),
        status: 'pending',
        created_at: this.clock.unixSeconds()
      })
      .run();

    await tx.orm
      .insert(s.material_deletion_members)
      .values({ material_id: input.materialId, deletion_id: input.materialId })
      .run();

    return this.materialDeletion(tx, input.materialId);
  }

  async retry(tx: Transaction, input: { materialId: MaterialId; pendingTerminal: boolean }) {
    const prior = await this.materialDeletion(tx, input.materialId);

    if (prior.status === 'failed' || (prior.status === 'pending' && input.pendingTerminal))
      await tx.orm
        .update(s.material_deletions)
        .set({ status: 'pending', error_kind: null, attempt: prior.attempt + 1 })
        .where(eq(s.material_deletions.material_id, prior.materialId))
        .run();

    return this.materialDeletion(tx, input.materialId);
  }

  async settle(
    tx: Transaction,
    input: { materialId: MaterialId; attempt: number; errorKind: ErrorKind | null }
  ) {
    const prior = await this.materialDeletion(tx, input.materialId);

    if (prior.status === 'completed' || prior.attempt !== input.attempt) return prior;

    await tx.orm
      .update(s.material_deletions)
      .set({
        status: input.errorKind === null ? 'completed' : 'failed',
        phase: input.errorKind === null ? 'completed' : prior.phase,
        error_kind: input.errorKind,
        completed_at: input.errorKind === null ? this.clock.unixSeconds() : null
      })
      .where(eq(s.material_deletions.material_id, prior.materialId))
      .run();

    return this.materialDeletion(tx, input.materialId);
  }

  async scrub(tx: Transaction, id: MaterialId) {
    const deletion = await this.materialDeletion(tx, id);

    const versions = await tx.orm
      .select()
      .from(s.material_versions)
      .where(inArray(s.material_versions.material_id, [...deletion.materialIds]))
      .all();

    for (const v of versions) {
      await this.content.removeContent(tx, v.id);

      await tx.orm
        .update(s.material_versions)
        .set({ instruction: null, language: null })
        .where(eq(s.material_versions.id, v.id))
        .run();
    }

    await tx.orm
      .delete(s.project_materials)
      .where(inArray(s.project_materials.material_id, [...deletion.materialIds]))
      .run();

    await tx.orm
      .delete(s.note_materials)
      .where(inArray(s.note_materials.material_id, [...deletion.materialIds]))
      .run();

    await tx.orm
      .update(s.materials)
      .set({
        title: '-',
        description: null,
        creation_intent: sql`CASE WHEN create_key IS NULL THEN NULL ELSE '{}' END`,
        archived_at: this.clock.unixSeconds()
      })
      .where(inArray(s.materials.id, [...deletion.materialIds]))
      .run();

    await tx.orm
      .update(s.material_deletions)
      .set({ phase: 'retired' })
      .where(eq(s.material_deletions.material_id, deletion.materialId))
      .run();
  }
}
