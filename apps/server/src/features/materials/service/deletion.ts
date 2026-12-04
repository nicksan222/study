/** @file Coordinates exact Material deletion through feature-owned participants and native retirement. */

import { StudyError } from '@study/contracts';
import type { ErrorKind } from '@study/contracts';
import type { MaterialVersionId, MaterialId } from '@study/contracts';
import type { requestMaterialDeletionSchema, materialDeletionSchema } from '@study/contracts';
import { atomic, impactToken, publicationAtomic } from '@study/server';
import type { Transaction, Waiting } from '@study/server';
import { Context, Layer } from 'effect';

import { MaterialsStore } from '#server/features/materials/store/index';
import { Workflows } from '#server/features/workflows/index';

type Inspect = { token: string; requestIds: readonly string[] };

export type ParticipantSet = {
  Learning: {
    inspectMaterialHistory: (tx: Transaction, ids: readonly MaterialVersionId[]) => Inspect;
    prepareMaterialHistory: (
      tx: Transaction,
      ids: readonly MaterialVersionId[]
    ) => readonly string[];
    scrubMaterialHistory: (tx: Transaction, ids: readonly MaterialVersionId[]) => void;

    prepareMaterialDeletion: (tx: Transaction, ids: readonly MaterialId[]) => readonly string[];
    scrubMaterialDeletion: (tx: Transaction, ids: readonly MaterialId[]) => void;
  };
};

export const DeletionParticipants = Context.Service<ParticipantSet>(
  'study/MaterialDeletionParticipants'
);

/** Runtime supplies public synchronous participants without reversing feature dependencies. */
export function deletionParticipantsLayer(participants: ParticipantSet) {
  return Layer.succeed(DeletionParticipants, participants);
}

/** Participants are merged beside the service by the runtime, so each use resolves them. */
export const deletionDependencies = { participants: () => DeletionParticipants };

export type DeletionWaiting = Waiting<typeof deletionDependencies>;

/** Events whose pending work a Material deletion or history prune retires. */
export const retiredEventTypes = [
  'PracticeSlotRequested',
  'QuizAnswerSubmitted',
  'MaterialPublished',
  'MaterialGenerationRequested',
  'MaterialGenerationFailed'
] as const;

function emit(tx: Transaction, value: typeof materialDeletionSchema.Type) {
  tx.emit({
    type: 'MaterialDeletionRequested',
    eventId: `${value.operationId}/${value.attempt}`,
    causationId: null,
    correlationId: value.operationId,
    inputVersion: 1,
    depth: 0,
    materialId: value.materialId,
    attempt: value.attempt
  });
}

function correlations(tx: Transaction, id: MaterialId) {
  return tx.store(MaterialsStore).deletionOwnership(id).requestIds;
}

function preview(tx: Transaction, materialId: MaterialId, participants: ParticipantSet) {
  const base = tx.store(MaterialsStore).deletionPreview(materialId);

  const learning = participants.Learning.inspectMaterialHistory(tx, base.versionIds);

  return {
    ...base,
    token: impactToken([base.token, learning.token]),
    privateRequestIds: [...new Set([...base.privateRequestIds, ...learning.requestIds])]
  };
}

export function materialDeletionOperations(waiting: DeletionWaiting) {
  return {
    previewDeletion: waiting(
      async (
        { participants: resolveParticipants, atomic },
        { materialId }: { materialId: MaterialId }
      ) => {
        const participants = await resolveParticipants();

        return atomic((tx) => preview(tx, materialId, participants));
      }
    ),
    deletion: atomic((tx, { materialId }: { materialId: MaterialId }) =>
      tx.store(MaterialsStore).deletion(materialId)
    ),
    requestDeletion: waiting(
      async (
        { participants: resolveParticipants, atomic },
        input: typeof requestMaterialDeletionSchema.Type
      ) => {
        const participants = await resolveParticipants();

        return atomic((tx) => {
          const previous = tx.store(MaterialsStore).findDeletion(input.materialId);

          if (
            previous === undefined &&
            preview(tx, input.materialId, participants).token !== input.token
          )
            throw new StudyError('invalid_input', 'Deletion preview changed');

          const base =
            previous === undefined
              ? tx.store(MaterialsStore).deletionPreview(input.materialId)
              : null;

          const status = tx.store(MaterialsStore).acceptDeletion({
            ...input,
            token: base?.token ?? input.token,
            operationId: crypto.randomUUID()
          });

          if (previous !== undefined) return status;

          const ownership = tx.store(MaterialsStore);

          ownership.prepareGenerationCleanup({
            kind: 'deletion',
            id: status.materialId
          });
          const learningIds = participants.Learning.prepareMaterialDeletion(tx, status.materialIds);

          ownership.retainDeletionRequests({
            deletionId: status.materialId,
            requestIds: learningIds,
            kind: 'learning'
          });
          ownership.retainDeletionRequests({
            deletionId: status.materialId,
            requestIds: ownership.deletionOwnership(status.materialId).publicationIds,
            kind: 'publication'
          });

          Workflows.retireCorrelations(tx, correlations(tx, status.materialId), retiredEventTypes);
          emit(tx, status);

          return status;
        });
      }
    ),
    retryDeletion: atomic((tx, { materialId }: { materialId: MaterialId }) => {
      const previous = tx.store(MaterialsStore).deletion(materialId);

      const status = tx.store(MaterialsStore).retryDeletion({
        materialId,
        pendingTerminal: Workflows.attemptTerminal(tx, previous.operationId, previous.attempt)
      });

      if (status.attempt !== previous.attempt) emit(tx, status);

      return status;
    }),
    materialDeletionExecutions: atomic((tx, id: MaterialId) =>
      Workflows.retireCorrelations(tx, correlations(tx, id), retiredEventTypes)
    ),
    finishMaterialDeletion: (input: { materialId: MaterialId; attempt: number }) =>
      DeletionParticipants.use(
        publicationAtomic((tx, participants) => {
          const status = tx.store(MaterialsStore).deletion(input.materialId);

          if (status.status === 'completed' || status.attempt !== input.attempt) return status;

          tx.store(MaterialsStore).scrubGenerationCleanup({
            kind: 'deletion',
            id: status.materialId
          });

          participants.Learning.scrubMaterialDeletion(tx, status.materialIds);

          tx.store(MaterialsStore).scrubDeletion(status.materialId);

          Workflows.scrubRetiredCorrelations(tx, correlations(tx, status.materialId));

          return tx.store(MaterialsStore).settleDeletion({ ...input, errorKind: null });
        })
      ),
    failMaterialDeletion: atomic(
      (tx, input: { materialId: MaterialId; attempt: number; errorKind: ErrorKind }) =>
        tx.store(MaterialsStore).settleDeletion(input)
    )
  };
}
