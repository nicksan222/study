/** @file Requests, resumes, cancels and publishes material generations. */

import type * as input from '@study/contracts';
import { StudyError } from '@study/contracts';
import type {
  ContentInput,
  ErrorKind,
  ProjectId,
  materialGenerationInputSchema,
  materialGenerationHistoryReferencesSchema,
  materialGenerationPublicationSchema,
  materialGenerationRequestedSchema
} from '@study/contracts';
import { atomic, publicationAtomic } from '@study/server';
import type { Transaction, Waiting } from '@study/server';

import {
  MaterialActiveGenerationsStore,
  MaterialGenerationStore
} from '#server/features/materials/store/index';
import { materialIntegrity } from '#server/features/materials/store/transactions';
import { Workflows } from '#server/features/workflows/index';

import { assertContentInputs } from './content-inputs.ts';

function generationCancelled(tx: Transaction, requestId: string) {
  return Workflows.correlatedExecutions(tx, requestId).some(
    (run) =>
      run.workflow === 'material-generation/v1' &&
      (run.status === 'cancelled' || run.status === 'cancelling')
  );
}

function assertGenerationActive(tx: Transaction, requestId: string) {
  if (generationCancelled(tx, requestId))
    throw new StudyError('cancelled', 'Cancelled generation cannot resume');
}

/** An unpublished request may resume only while active and backed by textual exact inputs. */
function assertGenerationResumable(
  tx: Transaction,
  request: {
    id: string;
    resultVersionId: unknown;
    inputs: readonly ContentInput[];
    projectId?: ProjectId | undefined;
  }
) {
  if (request.resultVersionId !== null) return [];

  assertGenerationActive(tx, request.id);

  return assertContentInputs(tx, request.inputs, request.projectId, true);
}

function emitGenerationRequested(
  tx: Transaction,
  value: Pick<
    typeof materialGenerationRequestedSchema.Type,
    'eventId' | 'requestId' | 'projectId' | 'kind'
  >
) {
  tx.emit({
    type: 'MaterialGenerationRequested',
    eventId: value.eventId,
    causationId: null,
    correlationId: value.requestId,
    inputVersion: 1,
    depth: 0,
    requestId: value.requestId,
    projectId: value.projectId,
    kind: value.kind
  });
}

export const generationDependencies = {
  cancelCorrelatedExecutions: Workflows.cancelCorrelatedExecutions
};

export function materialGenerationOperations(waiting: Waiting<typeof generationDependencies>) {
  return {
    materialGenerationHistory: atomic(
      (
        tx,
        value: {
          requestId: string;
          snapshot?: typeof materialGenerationHistoryReferencesSchema.Type;
        }
      ) => {
        assertGenerationActive(tx, value.requestId);
        const store = tx.store(MaterialGenerationStore);
        const request = store.materialGeneration(value);

        assertContentInputs(tx, request.inputs, request.projectId, true);

        return store.generationHistory({ request, snapshot: value.snapshot });
      }
    ),
    openGenerationScope: atomic((tx, value: { scopeId: string; projectId: ProjectId }) =>
      tx.store(MaterialGenerationStore).openScope(value)
    ),
    closeGenerationScope: atomic((tx, value: { scopeId: string; projectId: ProjectId }) =>
      tx.store(MaterialGenerationStore).closeScope(value)
    ),
    activeMaterialGenerations: atomic((tx, value: { projectId?: ProjectId }) =>
      tx
        .store(MaterialActiveGenerationsStore)
        .activeGenerations(value)
        .filter((request) => !generationCancelled(tx, request.id))
    ),
    materialGeneration: atomic(
      (tx, value: { requestId: string; eventId?: string; verifyOnly?: boolean }) => {
        const request = tx.store(MaterialGenerationStore).materialGeneration(value);

        const cancelled =
          request.resultVersionId === null &&
          (request.cancelled || generationCancelled(tx, request.id));

        if (!value.verifyOnly) assertGenerationResumable(tx, request);

        return { ...request, cancelled };
      }
    ),
    cancelMaterialGeneration: waiting(
      async ({ cancelCorrelatedExecutions, atomic }, value: { requestId: string }) => {
        const request = atomic((tx) => tx.store(MaterialGenerationStore).cancelGeneration(value));

        if (request.resultVersionId === null)
          await cancelCorrelatedExecutions(request.id, 'material-generation/v1');

        return request;
      }
    ),
    publishMaterialGeneration: publicationAtomic(
      (tx, value: typeof materialGenerationPublicationSchema.Type) => {
        const request = tx
          .store(MaterialGenerationStore)
          .materialGeneration({ requestId: value.requestId, verifyOnly: true });

        const inputSnapshots = assertGenerationResumable(tx, request);
        const result = materialIntegrity(() =>
          tx.store(MaterialGenerationStore).publishGeneration({ ...value, inputSnapshots })
        );

        if (result.event && result.materialId !== undefined)
          tx.emit({
            type: 'MaterialPublished',
            eventId: crypto.randomUUID(),
            causationId: result.event.eventId,
            correlationId: result.event.correlationId,
            inputVersion: 1,
            depth: result.event.depth + 1,
            materialId: result.materialId,
            materialVersionId: result.versionId,
            generationRequestId: value.requestId
          });

        return result.versionId;
      }
    ),
    retryMaterialGenerationOnce: atomic((tx, value: { requestId: string; retryId: string }) => {
      const { request, created } = tx.store(MaterialGenerationStore).prepareRetry(value);

      assertGenerationResumable(tx, request);

      if (created)
        emitGenerationRequested(tx, {
          eventId: value.retryId,
          requestId: request.id,
          projectId: request.projectId,
          kind: request.kind
        });

      return request;
    }),
    notifyMaterialGenerationFailed: publicationAtomic(
      (
        tx,
        value: {
          requestId: string;
          generationEventId: string;
          errorKind: ErrorKind;
        }
      ) => {
        const { request, event, failureId, created } = tx
          .store(MaterialGenerationStore)
          .prepareFailure(value);

        if (created)
          tx.emit({
            type: 'MaterialGenerationFailed',
            eventId: failureId,
            causationId: event.eventId,
            correlationId: request.id,
            inputVersion: 1,
            depth: event.depth + 1,
            requestId: request.id,
            projectId: request.projectId,
            kind: request.kind,
            generationEventId: event.eventId,
            errorKind: value.errorKind
          });
      }
    ),
    requestMaterialGeneration: atomic(
      (tx, value: typeof input.requestMaterialGenerationInputSchema.Type) => {
        const requestId = crypto.randomUUID();

        assertContentInputs(tx, value.inputs, value.projectId, true);

        const result = tx.store(MaterialGenerationStore).request({ requestId, request: value });

        emitGenerationRequested(tx, {
          eventId: requestId,
          requestId,
          projectId: result.projectId,
          kind: result.kind
        });

        return result;
      }
    ),
    requestMaterialGenerationAttemptOnce: atomic(
      (
        tx,
        value: {
          requestId: string;
          generationEventId: string;
          request: typeof materialGenerationInputSchema.Type;
        }
      ) => {
        assertContentInputs(tx, value.request.inputs, value.request.projectId, true);
        const initial = tx.store(MaterialGenerationStore).requestOnce(value);

        const prepared =
          initial.created || value.generationEventId === value.requestId
            ? { request: initial.request, created: initial.created }
            : tx
                .store(MaterialGenerationStore)
                .prepareRetry({ requestId: value.requestId, retryId: value.generationEventId });

        if (prepared.created)
          emitGenerationRequested(tx, {
            eventId: value.generationEventId,
            requestId: value.requestId,
            projectId: prepared.request.projectId,
            kind: prepared.request.kind
          });

        return prepared.request;
      }
    ),
    requestMaterialGenerationOnce: atomic(
      (tx, value: { requestId: string; request: typeof materialGenerationInputSchema.Type }) => {
        assertContentInputs(tx, value.request.inputs, value.request.projectId, true);
        const { request, created } = tx.store(MaterialGenerationStore).requestOnce(value);

        if (created)
          emitGenerationRequested(tx, {
            eventId: request.id,
            requestId: request.id,
            projectId: request.projectId,
            kind: request.kind
          });

        return request;
      }
    )
  };
}
