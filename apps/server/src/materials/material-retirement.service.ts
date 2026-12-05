import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type {
  ErrorKind,
  HistoryPreview,
  HistoryPrune,
  HistoryScope,
  MaterialDeletion,
  MaterialDeletionPreview,
  MaterialId,
  MaterialVersionId,
  RequestHistoryPrune,
  RequestMaterialDeletion,
  WorkflowEventType
} from '@study/contracts';

import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { jsonDigest } from '../core/workflows/schema-json.service.ts';
import { WorkflowRetirementService } from '../core/workflows/workflow-retirement.service.ts';
import { MaterialDeletionOwnershipRepository } from './material-deletion-ownership.repository.ts';
import { MaterialDeletionRepository } from './material-deletion.repository.ts';
import { MaterialGenerationCleanupRepository } from './material-generation-cleanup.repository.ts';
import { MaterialHistoryRepository } from './material-history.repository.ts';
import { MaterialsRepository } from './materials.repository.ts';

const changes = ['materials'] as const;

/** Events whose pending work a material deletion or history prune retires. */
const retiredEventTypes: readonly WorkflowEventType[] = [
  'PracticeSlotRequested',
  'QuizAnswerSubmitted',
  'MaterialPublished',
  'MaterialGenerationRequested',
  'MaterialGenerationFailed'
];

type Impact = { readonly token: string; readonly requestIds: readonly string[] };

/**
 * Learning state that depends on material versions. Learning registers itself at startup so a
 * deletion or history prune previews, retires and removes its private work in the same
 * transaction, without materials depending on learning.
 */
export interface MaterialLearningParticipant {
  inspectMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): Impact;
  prepareMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): readonly string[];
  scrubMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): void;
  prepareMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): readonly string[];
  scrubMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): void;
}

const noLearning: MaterialLearningParticipant = {
  inspectMaterialHistory: () => ({ token: '', requestIds: [] }),
  prepareMaterialHistory: () => [],
  scrubMaterialHistory: () => undefined,
  prepareMaterialDeletion: () => [],
  scrubMaterialDeletion: () => undefined
};

@Injectable()
export class MaterialRetirementService {
  private learning: MaterialLearningParticipant = noLearning;

  constructor(
    private readonly database: DatabaseService,
    private readonly repository: MaterialsRepository,
    private readonly history: MaterialHistoryRepository,
    private readonly deletions: MaterialDeletionRepository,
    private readonly deletionOwnership: MaterialDeletionOwnershipRepository,
    private readonly generation: MaterialGenerationCleanupRepository,
    private readonly retirement: WorkflowRetirementService,
    private readonly outbox: OutboxService
  ) {}

  /** Lets learning take part in material deletion and history pruning. */
  registerLearningParticipant(participant: MaterialLearningParticipant): void {
    this.learning = participant;
  }

  // History pruning

  previewHistoryPrune(scope: HistoryScope): Promise<HistoryPreview> {
    return Promise.try(() => this.database.read((tx) => this.historyPreview(tx, scope)));
  }

  requestHistoryPrune(input: RequestHistoryPrune): Promise<HistoryPrune> {
    return Promise.try(() =>
      this.database.transaction(changes, (tx) => {
        if (this.history.findMaterialHistory(tx, input) !== undefined)
          return this.history.accept(tx, input);

        const current = this.historyPreview(tx, input);

        if (
          current.token !== input.token ||
          jsonDigest(current.candidateIds) !== jsonDigest(input.candidateIds)
        )
          throw new StudyError('invalid_input', 'History preview changed');

        const state = this.history.accept(tx, input);

        this.generation.prepare(tx, {
          kind: 'history',
          id: state.operationId,
          versionIds: state.candidateIds
        });
        this.history.retain(tx, {
          operationId: state.operationId,
          requestIds: this.history.materialHistoryPublication(tx, state.candidateIds),
          kind: 'publication'
        });
        this.history.retain(tx, {
          operationId: state.operationId,
          requestIds: this.learning.inspectMaterialHistory(tx, state.candidateIds).requestIds,
          kind: 'learning'
        });
        this.learning.prepareMaterialHistory(tx, state.candidateIds);
        this.retirement.retire(tx, this.historyRequests(tx, state.operationId), retiredEventTypes);
        this.emitHistory(tx, state);

        return state;
      })
    );
  }

  historyPrune(input: { operationId: string }): HistoryPrune {
    return this.database.read((tx) => this.history.materialHistory(tx, input.operationId));
  }

  retryHistoryPrune(input: { operationId: string }): HistoryPrune {
    return this.database.transaction(changes, (tx) => {
      const prior = this.history.materialHistory(tx, input.operationId);
      const state = this.history.retry(tx, {
        ...input,
        pendingTerminal: this.repository.attemptTerminal(tx, prior.operationId, prior.attempt)
      });

      if (state.attempt !== prior.attempt) this.emitHistory(tx, state);

      return state;
    });
  }

  /** Retires the work of a prune; the returned runs are terminated after commit. */
  materialHistoryExecutions(operationId: string): string[] {
    return this.database.transaction(changes, (tx) =>
      this.retirement.retire(tx, this.historyRequests(tx, operationId), retiredEventTypes)
    );
  }

  finishMaterialHistory(input: { operationId: string; attempt: number }): HistoryPrune {
    return this.database.transaction(changes, (tx) => {
      const state = this.history.materialHistory(tx, input.operationId);

      if (state.status === 'completed' || state.attempt !== input.attempt) return state;

      this.generation.scrub(tx, { kind: 'history', id: input.operationId });
      this.learning.scrubMaterialHistory(tx, state.candidateIds);
      this.history.scrub(tx, input);
      this.retirement.scrub(tx, this.historyRequests(tx, input.operationId));

      return this.history.settle(tx, { ...input, errorKind: null });
    });
  }

  failMaterialHistory(input: {
    operationId: string;
    attempt: number;
    errorKind: ErrorKind;
  }): HistoryPrune {
    return this.database.transaction(changes, (tx) => this.history.settle(tx, input));
  }

  private historyPreview(tx: Transaction, scope: HistoryScope): HistoryPreview {
    const base = this.history.materialHistoryPreview(tx, scope);
    const learning = this.learning.inspectMaterialHistory(tx, base.candidateIds);

    return {
      ...base,
      privateRequestIds: [...new Set([...base.privateRequestIds, ...learning.requestIds])],
      token: jsonDigest([base.token, learning.token])
    };
  }

  private historyRequests(tx: Transaction, operationId: string): string[] {
    return [...this.history.materialHistoryOwnership(tx, { operationId })];
  }

  private emitHistory(tx: Transaction, state: HistoryPrune) {
    this.outbox.emit(tx, {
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
    return Promise.try(() =>
      this.database.read((tx) => this.deletionPreview(tx, input.materialId))
    );
  }

  requestDeletion(input: RequestMaterialDeletion): Promise<MaterialDeletion> {
    return Promise.try(() =>
      this.database.transaction(changes, (tx) => {
        const prior = this.deletions.findMaterialDeletion(tx, input.materialId);

        if (prior === undefined && this.deletionPreview(tx, input.materialId).token !== input.token)
          throw new StudyError('invalid_input', 'Deletion preview changed');

        const base =
          prior === undefined ? this.deletions.materialDeletionPreview(tx, input.materialId) : null;
        const status = this.deletions.accept(tx, {
          ...input,
          token: base?.token ?? input.token,
          operationId: crypto.randomUUID()
        });

        if (prior !== undefined) return status;

        this.generation.prepare(tx, { kind: 'deletion', id: status.materialId });
        this.deletionOwnership.retain(tx, {
          deletionId: status.materialId,
          requestIds: this.learning.prepareMaterialDeletion(tx, status.materialIds),
          kind: 'learning'
        });
        this.deletionOwnership.retain(tx, {
          deletionId: status.materialId,
          requestIds: this.deletionOwnership.materialDeletionOwnership(tx, status.materialId)
            .publicationIds,
          kind: 'publication'
        });
        this.retirement.retire(tx, this.deletionRequests(tx, status.materialId), retiredEventTypes);
        this.emitDeletion(tx, status);

        return status;
      })
    );
  }

  deletion(input: { materialId: MaterialId }): MaterialDeletion {
    return this.database.read((tx) => this.deletions.materialDeletion(tx, input.materialId));
  }

  retryDeletion(input: { materialId: MaterialId }): MaterialDeletion {
    return this.database.transaction(changes, (tx) => {
      const prior = this.deletions.materialDeletion(tx, input.materialId);
      const status = this.deletions.retry(tx, {
        materialId: input.materialId,
        pendingTerminal: this.repository.attemptTerminal(tx, prior.operationId, prior.attempt)
      });

      if (status.attempt !== prior.attempt) this.emitDeletion(tx, status);

      return status;
    });
  }

  /** Retires the work of a deletion; the returned runs are terminated after commit. */
  materialDeletionExecutions(materialId: MaterialId): string[] {
    return this.database.transaction(changes, (tx) =>
      this.retirement.retire(tx, this.deletionRequests(tx, materialId), retiredEventTypes)
    );
  }

  finishMaterialDeletion(input: { materialId: MaterialId; attempt: number }): MaterialDeletion {
    return this.database.transaction(changes, (tx) => {
      const status = this.deletions.materialDeletion(tx, input.materialId);

      if (status.status === 'completed' || status.attempt !== input.attempt) return status;

      this.generation.scrub(tx, { kind: 'deletion', id: status.materialId });
      this.learning.scrubMaterialDeletion(tx, status.materialIds);
      this.deletions.scrub(tx, status.materialId);
      this.retirement.scrub(tx, this.deletionRequests(tx, status.materialId));

      return this.deletions.settle(tx, { ...input, errorKind: null });
    });
  }

  failMaterialDeletion(input: {
    materialId: MaterialId;
    attempt: number;
    errorKind: ErrorKind;
  }): MaterialDeletion {
    return this.database.transaction(changes, (tx) => this.deletions.settle(tx, input));
  }

  private deletionPreview(tx: Transaction, materialId: MaterialId): MaterialDeletionPreview {
    const base = this.deletions.materialDeletionPreview(tx, materialId);
    const learning = this.learning.inspectMaterialHistory(tx, base.versionIds);

    return {
      ...base,
      token: jsonDigest([base.token, learning.token]),
      privateRequestIds: [...new Set([...base.privateRequestIds, ...learning.requestIds])]
    };
  }

  private deletionRequests(tx: Transaction, materialId: MaterialId): string[] {
    return [...this.deletionOwnership.materialDeletionOwnership(tx, materialId).requestIds];
  }

  private emitDeletion(tx: Transaction, status: MaterialDeletion) {
    this.outbox.emit(tx, {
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
