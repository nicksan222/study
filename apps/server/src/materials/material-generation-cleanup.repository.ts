/** @file Claims and retires generation data for accepted material deletions and history prunes. */

import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type { MaterialId, MaterialVersionId } from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';
import { and, eq, inArray, sql } from '../core/database/index.ts';
import * as s from '../core/database/index.ts';

type DeletionScope = { kind: 'deletion'; id: MaterialId };

type HistoryScope = { kind: 'history'; id: string };

type RetirementScope = DeletionScope | HistoryScope;

type PrepareScope = DeletionScope | (HistoryScope & { versionIds: readonly MaterialVersionId[] });

@Injectable()
export class MaterialGenerationCleanupRepository {
  prepare(db: Transaction, scope: PrepareScope): void {
    const requests = this.affectedRequests(db, this.selectedVersions(db, scope));

    for (const request of requests) {
      const owner =
        scope.kind === 'deletion'
          ? this.deletionOwner(db, request.id)
          : this.historyOwner(db, request.id);

      if (owner) {
        if (owner.kind === 'generation' && owner.completed && this.isScrubbed(db, request.id))
          continue;

        throw new StudyError('invalid_input', 'Cleanup overlaps generation ownership');
      }

      this.retainRequest(db, scope, request.id);
    }
  }

  scrub(db: Transaction, scope: RetirementScope): void {
    const owners =
      scope.kind === 'deletion' ? s.material_deletion_requests : s.material_history_requests;
    const predicate =
      scope.kind === 'deletion'
        ? eq(s.material_deletion_requests.deletion_id, scope.id)
        : eq(s.material_history_requests.operation_id, scope.id);
    const requests = db.orm
      .select({ requestId: owners.request_id })
      .from(owners)
      .where(and(predicate, eq(owners.kind, 'generation')))
      .all();

    for (const request of requests) this.scrubRequest(db, request.requestId);
  }

  private selectedVersions(db: Transaction, scope: PrepareScope) {
    if (scope.kind === 'history') return scope.versionIds;

    const members = db.orm
      .select({ id: s.material_deletion_members.material_id })
      .from(s.material_deletion_members)
      .where(eq(s.material_deletion_members.deletion_id, scope.id));

    return db.orm
      .select({ id: s.material_versions.id })
      .from(s.material_versions)
      .where(inArray(s.material_versions.material_id, members))
      .all()
      .map((version) => version.id);
  }

  private deletionOwner(db: Transaction, requestId: string) {
    const owner = db.orm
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

  private historyOwner(db: Transaction, requestId: string) {
    const owner = db.orm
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

  private affectedRequests(db: Transaction, versionIds: readonly MaterialVersionId[]) {
    const requests = db.orm
      .select({ id: s.material_versions.generation_request_id })
      .from(s.material_versions)
      .where(inArray(s.material_versions.id, versionIds))
      .all()
      .flatMap((row) => (row.id === null ? [] : [row.id]));

    return db.orm
      .select()
      .from(s.material_generation_requests)
      .where(inArray(s.material_generation_requests.id, requests))
      .all();
  }

  private isScrubbed(db: Transaction, requestId: string) {
    const request = db.orm
      .select()
      .from(s.material_generation_requests)
      .where(eq(s.material_generation_requests.id, requestId))
      .get();

    const input = db.orm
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

  private scrubRequest(db: Transaction, requestId: string): void {
    db.orm
      .update(s.material_versions)
      .set({ instruction: null })
      .where(
        and(
          eq(s.material_versions.generation_request_id, requestId),
          sql`${s.material_versions.instruction} IS (SELECT json_extract(payload,'$.instruction') FROM material_generation_requests WHERE id=${requestId})`
        )
      )
      .run();

    db.orm
      .update(s.material_generation_requests)
      .set({
        payload: '{}',
        cancelled: true,
        result_version_id: null,
        result_hash: null
      })
      .where(eq(s.material_generation_requests.id, requestId))
      .run();

    db.orm
      .delete(s.material_evidence_inputs)
      .where(eq(s.material_evidence_inputs.request_id, requestId))
      .run();
  }

  private retainRequest(db: Transaction, scope: RetirementScope, requestId: string): void {
    if (scope.kind === 'deletion') {
      db.orm
        .insert(s.material_deletion_requests)
        .values({ request_id: requestId, deletion_id: scope.id, kind: 'generation' })
        .run();
    } else {
      db.orm
        .insert(s.material_history_requests)
        .values({ request_id: requestId, operation_id: scope.id, kind: 'generation' })
        .run();
    }
  }
}
