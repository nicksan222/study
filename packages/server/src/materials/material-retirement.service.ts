import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';

import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';
import { jsonDigest } from '#core/workflows/schema-json.service';
import { WorkflowRetirementService } from '#core/workflows/workflow-retirement.service';

import type { ErrorKind } from '../api/errors.ts';
import type { WorkflowEventType } from '../api/events.ts';
import type { MaterialId } from '../api/ids.ts';
import type { RequestMaterialDeletion } from './dto/delete-material.dto.ts';
import type { RequestHistoryPrune } from './dto/prune-history.dto.ts';
import type {
  MaterialDeletion,
  MaterialDeletionPreview
} from './entities/material-deletion.entity.ts';
import type {
  HistoryPreview,
  HistoryPrune,
  HistoryScope
} from './entities/material-history.entity.ts';
import * as featureErrors from './errors.ts';
import type { MaterialLearningParticipant } from './material-retirement.service.types.ts';
import { MaterialsRepository } from './materials.repository.ts';
import { MaterialDeletionOwnershipRepository } from './retirement/material-deletion-ownership.repository.ts';
import { MaterialDeletionRepository } from './retirement/material-deletion.repository.ts';
import { MaterialGenerationCleanupRepository } from './retirement/material-generation-cleanup.repository.ts';
import { MaterialHistoryRepository } from './retirement/material-history.repository.ts';

const changes = ['materials'] as const;

/** Events whose pending work a material deletion or history prune retires. */
const retiredEventTypes: readonly WorkflowEventType[] = [
  'PracticeSlotRequested',
  'QuizAnswerSubmitted',
  'MaterialPublished',
  'MaterialGenerationRequested',
  'MaterialGenerationFailed'
];

const noLearning: MaterialLearningParticipant = {
  inspectMaterialHistory: async () => ({ token: '', requestIds: [] }),
  prepareMaterialHistory: async () => [],
  scrubMaterialHistory: async () => undefined,
  prepareMaterialDeletion: async () => [],
  scrubMaterialDeletion: async () => undefined
};

/** Marks the provider that retires learning state within a material transaction. */
export const MaterialRetirementParticipant = DiscoveryService.createDecorator();

@Injectable()
export class MaterialRetirementService implements OnModuleInit {
  private learning: MaterialLearningParticipant = noLearning;

  constructor(
    private readonly database: DatabaseService,
    private readonly repository: MaterialsRepository,
    private readonly history: MaterialHistoryRepository,
    private readonly deletions: MaterialDeletionRepository,
    private readonly deletionOwnership: MaterialDeletionOwnershipRepository,
    private readonly generation: MaterialGenerationCleanupRepository,
    private readonly retirement: WorkflowRetirementService,
    private readonly outbox: OutboxService,
    private readonly discovery: DiscoveryService
  ) {}

  onModuleInit(): void {
    const [participant, duplicate] = this.discovery.getProviders({
      metadataKey: MaterialRetirementParticipant.KEY
    });

    if (duplicate)
      throw featureErrors.fromFailure(
        'internal',
        'Material retirement requires at most one learning participant'
      );

    this.learning =
      (participant?.instance as MaterialLearningParticipant | undefined) ?? noLearning;
  }

  // History pruning

  previewHistoryPrune(scope: HistoryScope): Promise<HistoryPreview> {
    return Promise.try(async () =>
      this.database.read(async (tx) => this.historyPreview(tx, scope))
    );
  }

  requestHistoryPrune(input: RequestHistoryPrune): Promise<HistoryPrune> {
    return Promise.try(async () =>
      this.database.transaction(changes, async (tx) => {
        if ((await this.history.findMaterialHistory(tx, input)) !== undefined)
          return this.history.accept(tx, input);

        const current = await this.historyPreview(tx, input);

        if (
          current.token !== input.token ||
          jsonDigest(current.candidateIds) !== jsonDigest(input.candidateIds)
        )
          throw featureErrors.invalidInput('History preview changed');

        const state = await this.history.accept(tx, input);

        await this.generation.prepare(tx, {
          kind: 'history',
          id: state.operationId,
          versionIds: state.candidateIds
        });
        await this.history.retain(tx, {
          operationId: state.operationId,
          requestIds: await this.history.materialHistoryPublication(tx, state.candidateIds),
          kind: 'publication'
        });
        await this.history.retain(tx, {
          operationId: state.operationId,
          requestIds: (await this.learning.inspectMaterialHistory(tx, state.candidateIds))
            .requestIds,
          kind: 'learning'
        });
        await this.learning.prepareMaterialHistory(tx, state.candidateIds);
        await this.retirement.retire(
          tx,
          await this.historyRequests(tx, state.operationId),
          retiredEventTypes
        );
        await this.emitHistory(tx, state);

        return state;
      })
    );
  }

  async historyPrune(input: { operationId: string }): Promise<HistoryPrune> {
    return this.database.read(async (tx) => this.history.materialHistory(tx, input.operationId));
  }

  async retryHistoryPrune(input: { operationId: string }): Promise<HistoryPrune> {
    return this.database.transaction(changes, async (tx) => {
      const prior = await this.history.materialHistory(tx, input.operationId);
      const state = await this.history.retry(tx, {
        ...input,
        pendingTerminal: await this.repository.attemptTerminal(tx, prior.operationId, prior.attempt)
      });

      if (state.attempt !== prior.attempt) await this.emitHistory(tx, state);

      return state;
    });
  }

  /** Retires the work of a prune; the returned runs are terminated after commit. */
  async materialHistoryExecutions(operationId: string): Promise<string[]> {
    return this.database.transaction(changes, async (tx) =>
      this.retirement.retire(tx, await this.historyRequests(tx, operationId), retiredEventTypes)
    );
  }

  async finishMaterialHistory(input: {
    operationId: string;
    attempt: number;
  }): Promise<HistoryPrune> {
    return this.database.transaction(changes, async (tx) => {
      const state = await this.history.materialHistory(tx, input.operationId);

      if (state.status === 'completed' || state.attempt !== input.attempt) return state;

      await this.generation.scrub(tx, { kind: 'history', id: input.operationId });
      await this.learning.scrubMaterialHistory(tx, state.candidateIds);
      await this.history.scrub(tx, input);
      await this.retirement.scrub(tx, await this.historyRequests(tx, input.operationId));

      return this.history.settle(tx, { ...input, errorKind: null });
    });
  }

  async failMaterialHistory(input: {
    operationId: string;
    attempt: number;
    errorKind: ErrorKind;
  }): Promise<HistoryPrune> {
    return this.database.transaction(changes, async (tx) => this.history.settle(tx, input));
  }

  private async historyPreview(tx: Transaction, scope: HistoryScope): Promise<HistoryPreview> {
    const base = await this.history.materialHistoryPreview(tx, scope);
    const learning = await this.learning.inspectMaterialHistory(tx, base.candidateIds);

    return {
      ...base,
      privateRequestIds: [...new Set([...base.privateRequestIds, ...learning.requestIds])],
      token: jsonDigest([base.token, learning.token])
    };
  }

  private async historyRequests(tx: Transaction, operationId: string): Promise<string[]> {
    return [...(await this.history.materialHistoryOwnership(tx, { operationId }))];
  }

  private async emitHistory(tx: Transaction, state: HistoryPrune) {
    await this.outbox.emit(tx, {
      type: 'MaterialHistoryPruneRequested',
      eventId: `${state.operationId}/${state.attempt}`,
      causationId: null,
      correlationId: state.operationId,
      inputVersion: 1,
      depth: 0,
      operationId: state.operationId,
      attempt: state.attempt
    });
  }

  // Deletion

  previewDeletion(input: { materialId: MaterialId }): Promise<MaterialDeletionPreview> {
    return Promise.try(async () =>
      this.database.read(async (tx) => this.deletionPreview(tx, input.materialId))
    );
  }

  requestDeletion(input: RequestMaterialDeletion): Promise<MaterialDeletion> {
    return Promise.try(async () =>
      this.database.transaction(changes, async (tx) => {
        const prior = await this.deletions.findMaterialDeletion(tx, input.materialId);

        if (
          prior === undefined &&
          (await this.deletionPreview(tx, input.materialId)).token !== input.token
        )
          throw featureErrors.invalidInput('Deletion preview changed');

        const base =
          prior === undefined
            ? await this.deletions.materialDeletionPreview(tx, input.materialId)
            : null;
        const status = await this.deletions.accept(tx, {
          ...input,
          token: base?.token ?? input.token,
          operationId: crypto.randomUUID()
        });

        if (prior !== undefined) return status;

        await this.generation.prepare(tx, { kind: 'deletion', id: status.materialId });
        await this.deletionOwnership.retain(tx, {
          deletionId: status.materialId,
          requestIds: await this.learning.prepareMaterialDeletion(tx, status.materialIds),
          kind: 'learning'
        });
        await this.deletionOwnership.retain(tx, {
          deletionId: status.materialId,
          requestIds: (
            await this.deletionOwnership.materialDeletionOwnership(tx, status.materialId)
          ).publicationIds,
          kind: 'publication'
        });
        await this.retirement.retire(
          tx,
          await this.deletionRequests(tx, status.materialId),
          retiredEventTypes
        );
        await this.emitDeletion(tx, status);

        return status;
      })
    );
  }

  async deletion(input: { materialId: MaterialId }): Promise<MaterialDeletion> {
    return this.database.read(async (tx) => this.deletions.materialDeletion(tx, input.materialId));
  }

  async retryDeletion(input: { materialId: MaterialId }): Promise<MaterialDeletion> {
    return this.database.transaction(changes, async (tx) => {
      const prior = await this.deletions.materialDeletion(tx, input.materialId);
      const status = await this.deletions.retry(tx, {
        materialId: input.materialId,
        pendingTerminal: await this.repository.attemptTerminal(tx, prior.operationId, prior.attempt)
      });

      if (status.attempt !== prior.attempt) await this.emitDeletion(tx, status);

      return status;
    });
  }

  /** Retires the work of a deletion; the returned runs are terminated after commit. */
  async materialDeletionExecutions(materialId: MaterialId): Promise<string[]> {
    return this.database.transaction(changes, async (tx) =>
      this.retirement.retire(tx, await this.deletionRequests(tx, materialId), retiredEventTypes)
    );
  }

  async finishMaterialDeletion(input: {
    materialId: MaterialId;
    attempt: number;
  }): Promise<MaterialDeletion> {
    return this.database.transaction(changes, async (tx) => {
      const status = await this.deletions.materialDeletion(tx, input.materialId);

      if (status.status === 'completed' || status.attempt !== input.attempt) return status;

      await this.generation.scrub(tx, { kind: 'deletion', id: status.materialId });
      await this.learning.scrubMaterialDeletion(tx, status.materialIds);
      await this.deletions.scrub(tx, status.materialId);
      await this.retirement.scrub(tx, await this.deletionRequests(tx, status.materialId));

      return this.deletions.settle(tx, { ...input, errorKind: null });
    });
  }

  async failMaterialDeletion(input: {
    materialId: MaterialId;
    attempt: number;
    errorKind: ErrorKind;
  }): Promise<MaterialDeletion> {
    return this.database.transaction(changes, async (tx) => this.deletions.settle(tx, input));
  }

  private async deletionPreview(
    tx: Transaction,
    materialId: MaterialId
  ): Promise<MaterialDeletionPreview> {
    const base = await this.deletions.materialDeletionPreview(tx, materialId);
    const learning = await this.learning.inspectMaterialHistory(tx, base.versionIds);

    return {
      ...base,
      token: jsonDigest([base.token, learning.token]),
      privateRequestIds: [...new Set([...base.privateRequestIds, ...learning.requestIds])]
    };
  }

  private async deletionRequests(tx: Transaction, materialId: MaterialId): Promise<string[]> {
    return [...(await this.deletionOwnership.materialDeletionOwnership(tx, materialId)).requestIds];
  }

  private async emitDeletion(tx: Transaction, status: MaterialDeletion) {
    await this.outbox.emit(tx, {
      type: 'MaterialDeletionRequested',
      eventId: `${status.operationId}/${status.attempt}`,
      causationId: null,
      correlationId: status.operationId,
      inputVersion: 1,
      depth: 0,
      materialId: status.materialId,
      attempt: status.attempt
    });
  }
}
