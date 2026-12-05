/** @file Material deletion owns exact scope, barriers and content retirement; native Workflow owns execution. */

import { Injectable } from '@nestjs/common';
import { StudyError, errorKindSchema } from '@study/contracts';
import { materialIdSchema } from '@study/contracts';
import type { ErrorKind, MaterialId } from '@study/contracts';
import type { requestMaterialDeletionSchema } from '@study/contracts';
import type { z } from 'zod';

import { Clock } from '../core/clock/clock.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { eq, inArray, sql } from '../core/database/index.ts';
import * as s from '../core/database/index.ts';
import { jsonDigest, parseStored } from '../core/workflows/schema-json.service.ts';
import { MaterialContentRepository } from './material-content.repository.ts';

@Injectable()
export class MaterialDeletionRepository {
  constructor(
    private readonly clock: Clock,
    private readonly content: MaterialContentRepository
  ) {}

  private member(tx: Transaction, id: MaterialId) {
    return tx.orm
      .select()
      .from(s.material_deletion_members)
      .where(eq(s.material_deletion_members.material_id, id))
      .get();
  }

  materialDeletion(tx: Transaction, id: MaterialId) {
    const member = this.member(tx, id);
    const row = tx.orm
      .select()
      .from(s.material_deletions)
      .where(eq(s.material_deletions.material_id, member?.deletion_id ?? id))
      .get();

    if (!row) throw new StudyError('not_found', 'Material deletion is unavailable');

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

  private replayScope(tx: Transaction, input: z.output<typeof requestMaterialDeletionSchema>) {
    const prior = this.materialDeletion(tx, input.materialId);
    const requested = [input.materialId];

    if (
      prior.materialId !== input.materialId ||
      requested.length !== prior.materialIds.length ||
      requested.some((id) => !prior.materialIds.includes(id))
    )
      throw new StudyError('invalid_input', 'Overlapping deletion has a different scope');

    return prior;
  }

  materialDeletionPreview(tx: Transaction, id: MaterialId) {
    if (!tx.orm.select().from(s.materials).where(eq(s.materials.id, id)).get())
      throw new StudyError('not_found', 'Material is unavailable');

    if (this.member(tx, id))
      throw new StudyError('invalid_input', 'Material deletion already accepted');

    const versions = tx.orm
      .select()
      .from(s.material_versions)
      .where(eq(s.material_versions.material_id, id))
      .all();
    const memberships = tx.orm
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

  findMaterialDeletion(tx: Transaction, id: MaterialId) {
    return this.member(tx, id) ? this.materialDeletion(tx, id) : undefined;
  }

  accept(
    tx: Transaction,
    input: z.output<typeof requestMaterialDeletionSchema> & { operationId: string }
  ) {
    if (this.member(tx, input.materialId)) return this.replayScope(tx, input);

    if (
      tx.orm
        .select()
        .from(s.material_history_prunes)
        .where(
          sql`${s.material_history_prunes.material_id} IN (${sql.join(
            [input.materialId].map((id) => sql`${id}`),
            sql`,`
          )}) AND ${s.material_history_prunes.status} != 'completed'`
        )
        .get()
    )
      throw new StudyError('invalid_input', 'Material history cleanup is pending');

    const current = this.materialDeletionPreview(tx, input.materialId);

    if (current.token !== input.token)
      throw new StudyError('invalid_input', 'Deletion preview changed');

    const ids = [input.materialId];

    if (
      tx.orm
        .select()
        .from(s.material_deletion_members)
        .where(inArray(s.material_deletion_members.material_id, ids))
        .get()
    )
      throw new StudyError('invalid_input', 'Deletion overlaps accepted scope');

    tx.orm
      .insert(s.material_deletions)
      .values({
        material_id: input.materialId,
        operation_id: input.operationId,
        selection: JSON.stringify(ids.map(String)),
        status: 'pending',
        created_at: this.clock.unixSeconds()
      })
      .run();

    for (const id of ids)
      tx.orm
        .insert(s.material_deletion_members)
        .values({ material_id: id, deletion_id: input.materialId })
        .run();

    return this.materialDeletion(tx, input.materialId);
  }

  retry(tx: Transaction, input: { materialId: MaterialId; pendingTerminal: boolean }) {
    const prior = this.materialDeletion(tx, input.materialId);

    if (prior.status === 'failed' || (prior.status === 'pending' && input.pendingTerminal))
      tx.orm
        .update(s.material_deletions)
        .set({ status: 'pending', error_kind: null, attempt: prior.attempt + 1 })
        .where(eq(s.material_deletions.material_id, prior.materialId))
        .run();

    return this.materialDeletion(tx, input.materialId);
  }

  settle(
    tx: Transaction,
    input: { materialId: MaterialId; attempt: number; errorKind: ErrorKind | null }
  ) {
    const prior = this.materialDeletion(tx, input.materialId);

    if (prior.status === 'completed' || prior.attempt !== input.attempt) return prior;

    tx.orm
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

  scrub(tx: Transaction, id: MaterialId) {
    const deletion = this.materialDeletion(tx, id);

    const versions = tx.orm
      .select()
      .from(s.material_versions)
      .where(inArray(s.material_versions.material_id, [...deletion.materialIds]))
      .all();

    for (const v of versions) {
      this.content.removeContent(tx, v.id);

      tx.orm
        .update(s.material_versions)
        .set({ instruction: null, language: null })
        .where(eq(s.material_versions.id, v.id))
        .run();
    }

    tx.orm
      .delete(s.project_materials)
      .where(inArray(s.project_materials.material_id, [...deletion.materialIds]))
      .run();

    tx.orm
      .delete(s.note_materials)
      .where(inArray(s.note_materials.material_id, [...deletion.materialIds]))
      .run();

    tx.orm
      .update(s.materials)
      .set({
        title: '-',
        description: null,
        creation_intent: sql`CASE WHEN create_key IS NULL THEN NULL ELSE '{}' END`,
        archived_at: this.clock.unixSeconds()
      })
      .where(inArray(s.materials.id, [...deletion.materialIds]))
      .run();

    tx.orm
      .update(s.material_deletions)
      .set({ phase: 'retired' })
      .where(eq(s.material_deletions.material_id, deletion.materialId))
      .run();
  }
}
