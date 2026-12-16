/** @file Persists bounded history intents, version barriers and exact publication ownership. */

import { Injectable } from '@nestjs/common';
import * as h from '@study/server/api';
import type { z } from 'zod';

import { Clock } from '#core/clock/clock.service';
import type { Transaction } from '#core/database/database.service';
import { eq, and, desc, inArray } from '#core/database/index';
import * as s from '#core/database/index';
import { OutboxService } from '#core/outbox/outbox.service';
import { jsonDigest, parseStored, stringify } from '#core/workflows/schema-json.service';

import { errorKindSchema } from '../../api/errors.ts';
import type { ErrorKind } from '../../api/errors.ts';
import * as featureErrors from '../errors.ts';
import { MaterialContentRepository } from '../library/material-content.repository.ts';
import { MaterialReadsRepository } from '../library/material-reads.repository.ts';
import { materialResource } from '../support/material-resource.ts';
import { historyBodyBytes } from './material-history-bytes.repository.ts';
import type { HistoryOperationKey } from './material-history.repository.types.ts';

@Injectable()
export class MaterialHistoryRepository {
  constructor(
    private readonly clock: Clock,
    private readonly outbox: OutboxService,
    private readonly content: MaterialContentRepository,
    private readonly reads: MaterialReadsRepository
  ) {}

  async materialHistory(tx: Transaction, operationId: string) {
    const row = materialResource.of(
      await tx.orm
        .select()
        .from(s.material_history_prunes)
        .where(eq(s.material_history_prunes.operation_id, operationId))
        .get()
    );

    return {
      operationId,
      materialId: row.material_id,
      policy: { keepLatest: Number(row.keep_latest) },
      candidateIds: parseStored(h.historyVersionIdsSchema, row.selection),
      status: row.status,
      attempt: Number(row.attempt),
      errorKind: row.error_kind === null ? null : errorKindSchema.parse(row.error_kind),
      completedAt: row.completed_at
    };
  }

  async materialHistoryPreview(
    tx: Transaction,
    { materialId, policy }: z.output<typeof h.historyScopeSchema>
  ) {
    await this.reads.materialRow(tx, materialId);

    const versions = await tx.orm
      .select()
      .from(s.material_versions)
      .where(eq(s.material_versions.material_id, materialId))
      .orderBy(desc(s.material_versions.number), desc(s.material_versions.id))
      .all();

    const pruned = new Set(
      (
        await tx.orm
          .select({ versionId: s.material_history_members.version_id })
          .from(s.material_versions)
          .innerJoin(
            s.material_history_members,
            eq(s.material_history_members.version_id, s.material_versions.id)
          )
          .where(eq(s.material_versions.material_id, materialId))
          .all()
      ).map((row) => row.versionId)
    );

    const retained = versions.filter((v) => !pruned.has(v.id));

    const latest = retained
      .filter((v) => v.status === 'published')
      .slice(0, policy.keepLatest)
      .map((v) => v.id);

    const protectedVersions: z.output<typeof h.historyPreviewSchema>['protected'][number][] = [];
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

    const references = (
      await tx.orm
        .select()
        .from(s.material_version_parents)
        .where(inArray(s.material_version_parents.parent_version_id, candidateIds))
        .all()
    ).map((row) => ({
      versionId: row.parent_version_id,
      dependentVersionId: row.version_id,
      relationship: 'parent' as const
    }));
    const outputs = versions
      .filter((v) => candidateIds.includes(v.id) && v.generation_request_id !== null)
      .map((v) => v.generation_request_id!);

    const requests = await tx.orm
      .select()
      .from(s.material_generation_requests)
      .where(inArray(s.material_generation_requests.id, outputs))
      .all();

    const publications = await this.historyPublications(tx, candidateIds);

    const citations = await tx.orm
      .select()
      .from(s.material_evidence_citations)
      .where(inArray(s.material_evidence_citations.version_id, candidateIds))
      .all();

    const bodies = await Array.fromAsync(candidateIds, async (id) =>
      this.reads.readVersion(tx, id)
    );

    const removedBodyBytes = await historyBodyBytes(tx, candidateIds);

    const value = {
      materialId,
      policy,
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
      token: jsonDigest({
        value,
        versions,
        bodies,
        requests,
        publications,
        citations
      })
    };
  }

  async findMaterialHistory(tx: Transaction, { operationId }: HistoryOperationKey) {
    return (await tx.orm
      .select()
      .from(s.material_history_prunes)
      .where(eq(s.material_history_prunes.operation_id, operationId))
      .get())
      ? await this.materialHistory(tx, operationId)
      : undefined;
  }

  async accept(tx: Transaction, input: z.output<typeof h.requestHistoryPruneSchema>) {
    const prior = await tx.orm
      .select()
      .from(s.material_history_prunes)
      .where(eq(s.material_history_prunes.operation_id, input.operationId))
      .get();

    if (prior) {
      if (
        prior.token !== input.token ||
        prior.material_id !== input.materialId ||
        Number(prior.keep_latest) !== input.policy.keepLatest ||
        prior.selection !== stringify(input.candidateIds)
      )
        throw featureErrors.invalidInput('History operation scope changed');

      return this.materialHistory(tx, input.operationId);
    }

    await this.reads.materialRow(tx, input.materialId);

    await tx.orm
      .insert(s.material_history_prunes)
      .values({
        operation_id: input.operationId,
        material_id: input.materialId,
        keep_latest: input.policy.keepLatest,
        token: input.token,
        selection: stringify(input.candidateIds),
        status: 'pending',
        created_at: this.clock.unixSeconds()
      })
      .run();

    for (const versionId of input.candidateIds)
      await tx.orm
        .insert(s.material_history_members)
        .values({ version_id: versionId, operation_id: input.operationId })
        .run();

    return this.materialHistory(tx, input.operationId);
  }

  async retain(
    tx: Transaction,
    {
      operationId,
      requestIds,
      kind
    }: HistoryOperationKey & {
      requestIds: readonly string[];
      kind: 'generation' | 'learning' | 'publication';
    }
  ) {
    for (const requestId of requestIds) {
      const stored = await tx.orm
        .select()
        .from(s.material_history_requests)
        .where(eq(s.material_history_requests.request_id, requestId))
        .get();

      if (stored && stored.operation_id !== operationId) {
        if ((await this.materialHistory(tx, stored.operation_id)).status !== 'completed')
          throw featureErrors.invalidInput('History cleanup overlaps an active operation');

        continue;
      }

      await tx.orm
        .insert(s.material_history_requests)
        .values({ operation_id: operationId, request_id: requestId, kind })
        .onConflictDoNothing()
        .run();
    }
  }

  async scrub(tx: Transaction, { operationId }: HistoryOperationKey) {
    const ids = (await this.materialHistory(tx, operationId)).candidateIds;

    for (const id of ids) {
      await this.content.removeContent(tx, id);
      await tx.orm
        .update(s.material_versions)
        .set({ instruction: null, language: null })
        .where(eq(s.material_versions.id, id))
        .run();
    }
  }

  async retry(
    tx: Transaction,
    { operationId, pendingTerminal }: HistoryOperationKey & { pendingTerminal: boolean }
  ) {
    const stored = await this.materialHistory(tx, operationId);

    if (stored.status === 'failed' || (stored.status === 'pending' && pendingTerminal))
      await tx.orm
        .update(s.material_history_prunes)
        .set({ status: 'pending', error_kind: null, attempt: stored.attempt + 1 })
        .where(eq(s.material_history_prunes.operation_id, operationId))
        .run();

    return this.materialHistory(tx, operationId);
  }

  async settle(
    tx: Transaction,
    {
      operationId,
      attempt,
      errorKind
    }: HistoryOperationKey & { attempt: number; errorKind: ErrorKind | null }
  ) {
    const stored = await this.materialHistory(tx, operationId);

    if (stored.status === 'completed' || stored.attempt !== attempt) return stored;

    await tx.orm
      .update(s.material_history_prunes)
      .set({
        status: errorKind === null ? 'completed' : 'failed',
        error_kind: errorKind,
        completed_at: errorKind === null ? this.clock.unixSeconds() : null
      })
      .where(
        and(
          eq(s.material_history_prunes.operation_id, operationId),
          eq(s.material_history_prunes.attempt, attempt)
        )
      )
      .run();

    return this.materialHistory(tx, operationId);
  }

  async materialHistoryOwnership(tx: Transaction, { operationId }: HistoryOperationKey) {
    return (
      await tx.orm
        .select()
        .from(s.material_history_requests)
        .where(eq(s.material_history_requests.operation_id, operationId))
        .all()
    ).map((r) => r.request_id);
  }

  async materialHistoryPublication(
    tx: Transaction,
    ids: z.output<typeof h.historyVersionIdsSchema>
  ) {
    return (await this.historyPublications(tx, ids)).map((row) => row.correlationId);
  }

  private async historyPublications(
    tx: Transaction,
    ids: z.output<typeof h.historyVersionIdsSchema>
  ) {
    return (
      await tx.orm
        .select()
        .from(s.workflowEvents)
        .where(eq(s.workflowEvents.type, 'MaterialPublished'))
        .all()
    ).filter((row) => {
      if (row.payload === '{}') return false;

      const event = this.outbox.decode(row.payload);

      return event.type === 'MaterialPublished' && ids.includes(event.materialVersionId);
    });
  }
}
