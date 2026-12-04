/** @file Persists bounded history intents, version barriers and exact publication ownership. */

import { StudyError, errorKindSchema } from '@study/contracts';
import type { ErrorKind } from '@study/contracts';
import type * as h from '@study/contracts';
import { historyVersionIdsSchema } from '@study/contracts';
import { eq, and, desc, inArray } from '@study/db';
import * as s from '@study/db';
import { unixSeconds, decodeEvent, impactToken } from '@study/server';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

import { makeContent } from './content.ts';
import { makeHistoryBodyBytes } from './history-bytes.ts';
import { makeReads, required } from './reads.ts';

function historyPublications(db: StoreResources['db'], ids: typeof h.historyVersionIdsSchema.Type) {
  return db.orm
    .select()
    .from(s.workflowEvents)
    .where(eq(s.workflowEvents.type, 'MaterialPublished'))
    .all()
    .filter((row) => {
      if (row.payload === '{}') return false;

      const event = decodeEvent(row.payload);

      return event.type === 'MaterialPublished' && ids.includes(event.materialVersionId);
    });
}

function makeHistory(resources: StoreResources) {
  const { db, clock } = resources;

  const reads = makeReads(resources);
  const historyBodyBytes = makeHistoryBodyBytes(resources);

  const { removeContent } = makeContent(resources);

  const idsCodec = Schema.fromJsonString(Schema.toCodecJson(historyVersionIdsSchema));

  function status(operationId: string) {
    const row = required(
      db.orm
        .select()
        .from(s.material_history_prunes)
        .where(eq(s.material_history_prunes.operation_id, operationId))
        .get()
    );

    return {
      operationId,
      materialId: row.material_id,
      policy: { keepLatest: Number(row.keep_latest) },
      candidateIds: Schema.decodeUnknownSync(idsCodec)(row.selection),
      status: row.status,
      attempt: Number(row.attempt),
      errorKind:
        row.error_kind === null ? null : Schema.decodeUnknownSync(errorKindSchema)(row.error_kind),
      completedAt: row.completed_at
    };
  }

  function preview(input: typeof h.historyScopeSchema.Type) {
    reads.materialRow(input.materialId);

    const versions = db.orm
      .select()
      .from(s.material_versions)
      .where(eq(s.material_versions.material_id, input.materialId))
      .orderBy(desc(s.material_versions.number), desc(s.material_versions.id))
      .all();

    const pruned = db.orm
      .select()
      .from(s.material_history_members)
      .all()
      .map((v) => v.version_id);

    const retained = versions.filter((v) => !pruned.includes(v.id));

    const latest = retained
      .filter((v) => v.status === 'published')
      .slice(0, input.policy.keepLatest)
      .map((v) => v.id);

    const protectedVersions: (typeof h.historyPreviewSchema.Type)['protected'][number][] = [];
    const eligible = retained.filter((version) => {
      const reason =
        version.status === 'draft' ? 'draft' : latest.includes(version.id) ? 'keep_latest' : null;

      if (reason !== null) protectedVersions.push({ versionId: version.id, reason });

      return reason === null;
    });

    // Oldest first; another explicit preview is required for each bounded batch.
    const candidateIds = eligible
      .toReversed()
      .slice(0, 100)
      .map((v) => v.id);

    const references = db.orm
      .select()
      .from(s.material_version_parents)
      .where(inArray(s.material_version_parents.parent_version_id, candidateIds))
      .all()
      .map((row) => ({
        versionId: row.parent_version_id,
        dependentVersionId: row.version_id,
        relationship: 'parent' as const
      }));
    const outputs = versions
      .filter((v) => candidateIds.includes(v.id) && v.generation_request_id !== null)
      .map((v) => v.generation_request_id!);

    const requests = db.orm
      .select()
      .from(s.material_generation_requests)
      .where(inArray(s.material_generation_requests.id, outputs))
      .all();

    const publications = historyPublications(db, candidateIds);

    const citations = db.orm
      .select()
      .from(s.material_evidence_citations)
      .where(inArray(s.material_evidence_citations.version_id, candidateIds))
      .all();

    const bodies = candidateIds.map((id) => reads.readVersion(id));

    const removedBodyBytes = historyBodyBytes(candidateIds);

    // Only the scope belongs in the hashed impact; callers may pass a full prune request.
    const value = {
      materialId: input.materialId,
      policy: { keepLatest: input.policy.keepLatest },
      candidateIds,
      hasMore: eligible.length > 100,
      protected: protectedVersions,
      references,
      privateRequestIds: [...new Set([...outputs, ...publications.map((e) => e.correlationId)])],
      removedBodyBytes,
      byteSemantics: 'learning_body_columns' as const
    };

    return {
      ...value,
      token: impactToken({
        value,
        versions,
        bodies,
        requests,
        publications,
        citations
      })
    };
  }

  function scrub(operationId: string) {
    const ids = status(operationId).candidateIds;

    for (const id of ids) {
      removeContent(id);

      db.orm
        .update(s.material_versions)
        .set({ instruction: null, language: null })
        .where(eq(s.material_versions.id, id))
        .run();
    }
  }

  return { db, clock, idsCodec, status, preview, scrub };
}

/** Version history prune rows over one transaction. */
export function makeHistoryRows(resources: StoreResources) {
  const { db, clock, idsCodec, status, preview, scrub } = makeHistory(resources);

  return {
    historyPrune: ({ operationId }: typeof h.historyOperationKeySchema.Type) => status(operationId),
    findHistoryPrune({ operationId }: typeof h.historyOperationKeySchema.Type) {
      return db.orm.query.material_history_prunes
        .findFirst({ where: { operation_id: operationId } })
        .sync()
        ? status(operationId)
        : undefined;
    },
    acceptHistoryPrune(input: typeof h.requestHistoryPruneSchema.Type) {
      const previous = db.orm.query.material_history_prunes
        .findFirst({ where: { operation_id: input.operationId } })
        .sync();

      if (previous) {
        if (
          previous.token !== input.token ||
          previous.material_id !== input.materialId ||
          Number(previous.keep_latest) !== input.policy.keepLatest ||
          previous.selection !== Schema.encodeSync(idsCodec)(input.candidateIds)
        )
          throw new StudyError('invalid_input', 'History operation scope changed');

        return status(input.operationId);
      }

      makeReads(resources).materialRow(input.materialId);

      db.orm
        .insert(s.material_history_prunes)
        .values({
          operation_id: input.operationId,
          material_id: input.materialId,
          keep_latest: input.policy.keepLatest,
          token: input.token,
          selection: Schema.encodeSync(idsCodec)(input.candidateIds),
          status: 'pending',
          created_at: unixSeconds(clock)
        })
        .run();

      for (const versionId of input.candidateIds)
        db.orm
          .insert(s.material_history_members)
          .values({ version_id: versionId, operation_id: input.operationId })
          .run();

      return status(input.operationId);
    },
    retainHistoryRequests({
      operationId,
      requestIds,
      kind
    }: {
      operationId: string;
      requestIds: readonly string[];
      kind: 'generation' | 'learning' | 'publication';
    }) {
      for (const requestId of requestIds) {
        const old = db.orm.query.material_history_requests
          .findFirst({ where: { request_id: requestId } })
          .sync();

        if (old && old.operation_id !== operationId) {
          if (status(old.operation_id).status !== 'completed')
            throw new StudyError('invalid_input', 'History cleanup overlaps an active operation');

          continue;
        }

        db.orm
          .insert(s.material_history_requests)
          .values({ operation_id: operationId, request_id: requestId, kind })
          .onConflictDoNothing()
          .run();
      }
    },
    scrubHistory: ({ operationId }: typeof h.historyOperationKeySchema.Type) => scrub(operationId),
    retryHistoryPrune({
      operationId,
      pendingTerminal
    }: {
      operationId: string;
      pendingTerminal: boolean;
    }) {
      const old = status(operationId);

      if (old.status === 'failed' || (old.status === 'pending' && pendingTerminal))
        db.orm
          .update(s.material_history_prunes)
          .set({ status: 'pending', error_kind: null, attempt: old.attempt + 1 })
          .where(eq(s.material_history_prunes.operation_id, operationId))
          .run();

      return status(operationId);
    },
    settleHistoryPrune({
      operationId,
      attempt,
      errorKind
    }: {
      operationId: string;
      attempt: number;
      errorKind: ErrorKind | null;
    }) {
      const old = status(operationId);

      if (old.status === 'completed' || old.attempt !== attempt) return old;

      db.orm
        .update(s.material_history_prunes)
        .set({
          status: errorKind === null ? 'completed' : 'failed',
          error_kind: errorKind,
          completed_at: errorKind === null ? unixSeconds(clock) : null
        })
        .where(
          and(
            eq(s.material_history_prunes.operation_id, operationId),
            eq(s.material_history_prunes.attempt, attempt)
          )
        )
        .run();

      return status(operationId);
    },
    historyPreview: preview,
    historyRequestIds: ({ operationId }: typeof h.historyOperationKeySchema.Type) =>
      db.orm.query.material_history_requests
        .findMany({ where: { operation_id: operationId } })
        .sync()
        .map((r) => r.request_id),
    historyPublicationIds: (ids: typeof h.historyVersionIdsSchema.Type) =>
      historyPublications(db, ids).map((row) => row.correlationId)
  };
}
