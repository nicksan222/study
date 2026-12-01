/** @file Shares generation cancellation, request and publication participants within Materials. */

import { StudyError } from '@study/contracts';
import type { materialGenerationRequestedSchema } from '@study/contracts';
import type { MaterialId, MaterialVersionId } from '@study/contracts';
import type { Transaction } from '@study/server';

import { Workflows } from '#server/features/workflows/index';

export function assertGenerationActive(tx: Transaction, requestId: string) {
  if (
    Workflows.correlatedExecutions(tx, requestId).some(
      (run) =>
        run.workflow === 'material-generation/v1' &&
        (run.status === 'cancelled' || run.status === 'cancelling')
    )
  )
    throw new StudyError('cancelled', 'Cancelled generation cannot resume');
}

export function emitGenerationRequested(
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

export function emitGenerationPublication(
  tx: Transaction,
  requestId: string,
  result: {
    event: typeof materialGenerationRequestedSchema.Type | null;
    materialId?: MaterialId | undefined;
    versionId: MaterialVersionId;
  }
) {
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
      generationRequestId: requestId
    });
}
