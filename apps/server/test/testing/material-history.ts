import type { MaterialId, ContentSnapshotId } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Drives exact history pruning and source projection through native Workflows.       │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Shares real acceptance, event lookup and cleanup across retention regression suites.   │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Fixtures own SQLite lifetime; production services and native guards own all mutations.   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { MaterialsRpc } from '@study/contracts';
import { eq } from '@study/db';
import * as s from '@study/db';
import { decodeEvent } from '@study/server';
import type { test } from '@study/testing';
import { Effect, Layer } from 'effect';
import { RpcTest } from 'effect/rpc';
import { WorkflowEngine } from 'effect/workflow';

import { MaterialsRpcLive } from '#server/features/materials/rpc/index';
import {
  materialHistoryWorkflow,
  materialHistoryRegistration
} from '#server/features/materials/workflows/history';
import {
  sourceIngestionWorkflow,
  sourceIngestionHandler,
  sourceCorrectionWorkflow,
  sourceCorrectionHandler
} from '#server/features/sources/workflows/index';
import { testLiveQueries } from '#testing/live-queries';
import type { MaterialDeletionFixture } from '#testing/material-deletion';
import { admitTestExecution, refreshTestExecution } from '#testing/workflow-admission';
import { decodedEvents } from '#testing/workflow-engine';

type TestAssertion = Pick<test.server.Context, 'assert'>['assert'];

function historyEvent(f: MaterialDeletionFixture, operationId: string, assert: TestAssertion) {
  const event = decodedEvents(f.context, 'MaterialHistoryPruneRequested').findLast(
    (event) => event.operationId === operationId
  );

  assert.ok(event);

  return event;
}

export function cleanupHistory(
  f: MaterialDeletionFixture,
  operationId: string,
  assert: TestAssertion
) {
  const event = historyEvent(f, operationId, assert);

  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const engine = yield* WorkflowEngine.WorkflowEngine;

        const result = yield* engine
          .execute(materialHistoryWorkflow, {
            executionId: `history-test/${event.eventId}`,
            payload: { event }
          })
          .pipe(
            Effect.onExit(() =>
              refreshTestExecution(
                f.context,
                materialHistoryWorkflow,
                `history-test/${event.eventId}`
              )
            )
          );

        return result;
      }).pipe(Effect.provide(materialHistoryRegistration.layer), Effect.provide(f.services()))
    )
  );
}

export function acceptHistory(
  f: MaterialDeletionFixture,
  materialId: MaterialId,
  operationId: string
) {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const client = yield* RpcTest.makeClient(MaterialsRpc, { flatten: true });

        const scope = { materialId, policy: { keepLatest: 1 } };

        const preview = yield* client('materials.previewHistoryPrune', scope);

        return yield* client('materials.requestHistoryPrune', {
          ...scope,
          operationId,
          candidateIds: preview.candidateIds,
          token: preview.token
        });
      }).pipe(
        Effect.provide(
          MaterialsRpcLive.pipe(Layer.provide(testLiveQueries)).pipe(Layer.provideMerge(f.domain()))
        )
      )
    )
  );
}

export function processSource(
  f: MaterialDeletionFixture,
  assert: TestAssertion,
  correction = false
) {
  const row = f.context.db.orm
    .select()
    .from(s.workflowEvents)
    .where(
      eq(
        s.workflowEvents.type,
        correction ? 'SourceCorrectionRequested' : 'SourceProcessingRequested'
      )
    )
    .all()
    .at(-1);

  const event = row === undefined ? undefined : decodeEvent(row.payload);

  assert.ok(
    event?.type === 'SourceProcessingRequested' || event?.type === 'SourceCorrectionRequested'
  );

  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const engine = yield* WorkflowEngine.WorkflowEngine;

        yield* engine.register(sourceIngestionWorkflow, sourceIngestionHandler);

        yield* engine.register(sourceCorrectionWorkflow, sourceCorrectionHandler);

        if (event.type === 'SourceCorrectionRequested')
          admitTestExecution(f.context, sourceCorrectionWorkflow, `correction/${event.eventId}`, {
            event
          });
        else
          admitTestExecution(f.context, sourceIngestionWorkflow, `ingestion/${event.eventId}`, {
            event
          });

        const documentId: ContentSnapshotId =
          event.type === 'SourceCorrectionRequested'
            ? yield* engine
                .execute(sourceCorrectionWorkflow, {
                  executionId: `correction/${event.eventId}`,
                  payload: { event }
                })
                .pipe(
                  Effect.onExit(() =>
                    refreshTestExecution(
                      f.context,
                      sourceCorrectionWorkflow,
                      `correction/${event.eventId}`
                    )
                  )
                )
            : yield* engine
                .execute(sourceIngestionWorkflow, {
                  executionId: `ingestion/${event.eventId}`,
                  payload: { event }
                })
                .pipe(
                  Effect.onExit(() =>
                    refreshTestExecution(
                      f.context,
                      sourceIngestionWorkflow,
                      `ingestion/${event.eventId}`
                    )
                  )
                );

        const indexed = decodedEvents(f.context, 'SourceIndexed').findLast(
          (e) => e.documentId === documentId
        );

        assert.ok(indexed);

        return { documentId };
      }).pipe(Effect.provide(materialHistoryRegistration.layer), Effect.provide(f.services()))
    )
  );
}
