/** @file Claims and retires generation data for accepted material deletions and history prunes. */

import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import { and, eq, inArray, sql } from '#core/database/index';
import * as s from '#core/database/index';

import type { MaterialVersionId } from '../../api/ids.ts';
import * as featureErrors from '../errors.ts';
import type {
  PrepareScope,
  RetirementScope
} from './material-generation-cleanup.repository.types.ts';

@Injectable()
export class MaterialGenerationCleanupRepository {
  async prepare(db: Transaction, scope: PrepareScope): Promise<void> {
    const requests = await this.affectedRequests(db, await this.selectedVersions(db, scope));

    for (const request of requests) {
      const owner =
        scope.kind === 'deletion'
          ? await this.deletionOwner(db, request.id)
          : await this.historyOwner(db, request.id);

      if (owner) {
        if (
          owner.kind === 'generation' &&
          owner.completed &&
          (await this.isScrubbed(db, request.id))
        )
          continue;

        throw featureErrors.invalidInput('Cleanup overlaps generation ownership');
      }

      await this.retainRequest(db, scope, request.id);
    }
  }

  async scrub(db: Transaction, scope: RetirementScope): Promise<void> {
    const owners =
      scope.kind === 'deletion' ? s.material_deletion_requests : s.material_history_requests;
    const predicate =
      scope.kind === 'deletion'
        ? eq(s.material_deletion_requests.deletion_id, scope.id)
        : eq(s.material_history_requests.operation_id, scope.id);
    const requests = await db.orm
      .select({ requestId: owners.request_id })
      .from(owners)
      .where(and(predicate, eq(owners.kind, 'generation')))
      .all();

    for (const request of requests) await this.scrubRequest(db, request.requestId);
  }

  private async selectedVersions(db: Transaction, scope: PrepareScope) {
    if (scope.kind === 'history') return scope.versionIds;

    const members = db.orm
      .select({ id: s.material_deletion_members.material_id })
      .from(s.material_deletion_members)
      .where(eq(s.material_deletion_members.deletion_id, scope.id));

    return (
      await db.orm
        .select({ id: s.material_versions.id })
        .from(s.material_versions)
        .where(inArray(s.material_versions.material_id, members))
        .all()
    ).map((version) => version.id);
  }

  private async deletionOwner(db: Transaction, requestId: string) {
    const owner = await db.orm
      .select({
        kind: s.material_deletion_requests.kind,
        status: s.material_deletions.status,
        phase: s.material_deletions.phase
      })
      .from(s.material_deletion_requests)
      .leftJoin(
        s.material_deletions,
        eq(s.material_deletions.material_id, s.material_deletion_requests.deletion_id)
      )
      .where(eq(s.material_deletion_requests.request_id, requestId))
      .get();

    return (
      owner && {
        kind: owner.kind,
        completed: owner.status === 'completed' && owner.phase === 'completed'
      }
    );
  }

  private async historyOwner(db: Transaction, requestId: string) {
    const owner = await db.orm
      .select({
        kind: s.material_history_requests.kind,
        status: s.material_history_prunes.status
      })
      .from(s.material_history_requests)
      .innerJoin(
        s.material_history_prunes,
        eq(s.material_history_prunes.operation_id, s.material_history_requests.operation_id)
      )
      .where(eq(s.material_history_requests.request_id, requestId))
      .get();

    return owner && { kind: owner.kind, completed: owner.status === 'completed' };
  }

  private async affectedRequests(db: Transaction, versionIds: readonly MaterialVersionId[]) {
    const requests = (
      await db.orm
        .select({ id: s.material_versions.generation_request_id })
        .from(s.material_versions)
        .where(inArray(s.material_versions.id, versionIds))
        .all()
    ).flatMap((row) => (row.id === null ? [] : [row.id]));

    return db.orm
      .select()
      .from(s.material_generation_requests)
      .where(inArray(s.material_generation_requests.id, requests))
      .all();
  }

  private async isScrubbed(db: Transaction, requestId: string) {
    const request = await db.orm
      .select()
      .from(s.material_generation_requests)
      .where(eq(s.material_generation_requests.id, requestId))
      .get();

    const input = await db.orm
      .select()
      .from(s.material_evidence_inputs)
      .where(eq(s.material_evidence_inputs.request_id, requestId))
      .get();

    return (
      request?.payload === '{}' &&
      request.cancelled &&
      request.result_version_id === null &&
      request.result_hash === null &&
      input === undefined
    );
  }

  private async scrubRequest(db: Transaction, requestId: string): Promise<void> {
    await db.orm
      .update(s.material_versions)
      .set({ instruction: null })
      .where(
        and(
          eq(s.material_versions.generation_request_id, requestId),
          sql`${s.material_versions.instruction} IS (SELECT json_extract(payload,'$.instruction') FROM material_generation_requests WHERE id=${requestId})`
        )
      )
      .run();

    await db.orm
      .update(s.material_generation_requests)
      .set({
        payload: '{}',
        cancelled: true,
        result_version_id: null,
        result_hash: null
      })
      .where(eq(s.material_generation_requests.id, requestId))
      .run();

    await db.orm
      .delete(s.material_evidence_inputs)
      .where(eq(s.material_evidence_inputs.request_id, requestId))
      .run();
  }

  private async retainRequest(
    db: Transaction,
    scope: RetirementScope,
    requestId: string
  ): Promise<void> {
    if (scope.kind === 'deletion') {
      await db.orm
        .insert(s.material_deletion_requests)
        .values({ request_id: requestId, deletion_id: scope.id, kind: 'generation' })
        .run();
    } else {
      await db.orm
        .insert(s.material_history_requests)
        .values({ request_id: requestId, operation_id: scope.id, kind: 'generation' })
        .run();
    }
  }
}
