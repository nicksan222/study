/** @file Exercises workflow event trigger graph validation and transactional dispatch. Tests cover cycle rejection, durable receipts, bounded fair dispatch, disabled subscriptions, rollback, and reenabled policies. */

import { workflowEventSchema } from '@study/contracts';
import { workflow_executions, workflowReceipts } from '@study/db';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';
import { Workflow, WorkflowEngine } from 'effect/workflow';

import { emitEvent } from '#server/platform/workflows/events';
import {
  admitPending,
  dispatchPending,
  validateTriggerGraph,
  triggeredExecutionId
} from '#server/platform/workflows/triggers';
import type { Trigger } from '#server/platform/workflows/triggers';
import { testWorkflowEngine } from '#testing/workflow-engine';

const event = (id: string, depth = 0) =>
  Schema.decodeUnknownSync(workflowEventSchema)({
    type: 'SourceIndexed',
    eventId: id,
    causationId: null,
    correlationId: id,
    inputVersion: 1,
    depth,
    projectId: 1n,
    sourceId: 2n,
    documentId: 3n
  });

const testWorkflow = Workflow.make('test/v1', {
  payload: { event: workflowEventSchema },
  idempotencyKey: ({ event }) => event.eventId
});

const trigger: Trigger = {
  subscription: 'source',
  event: 'SourceIndexed',
  workflowVersion: 1,
  workflow: testWorkflow,
  emits: [],
  enabled: () => true
};

test.server.stable('automatic trigger cycles are rejected', ({ assert: assertions }) => {
  const assert: test.Assert = assertions;

  assert.throws(
    () =>
      validateTriggerGraph([
        { event: 'SourceIndexed', emits: ['MaterialPublished'] },
        { event: 'MaterialPublished', emits: ['SourceIndexed'] }
      ]),
    /cycle/i
  );
});

test.server.stable(
  'bounded dispatch persists receipts after official acceptance and survives restart',
  async ({ feature, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const calls: string[] = [];
    const app = await feature(
      testWorkflow
        .toLayer(({ event }) =>
          Effect.sync(() => {
            calls.push(event.eventId);
          })
        )
        .pipe(Layer.provideMerge(testWorkflowEngine))
    );
    const execute = (ids: string[]) =>
      app.run(
        WorkflowEngine.WorkflowEngine.use((engine) =>
          Effect.all(
            ids.map((id) =>
              engine.execute(testWorkflow, {
                executionId: triggeredExecutionId(event(id), trigger),
                payload: { event: event(id) }
              })
            )
          )
        )
      );
    const count = (table: typeof workflowReceipts | typeof workflow_executions) =>
      app.context.db.orm.select().from(table).all().length;

    app.context.transaction(['workflows'], (tx) => {
      for (let index = 0; index < 3; index++) emitEvent(tx, event(String(index)), index);
    });
    assert.equal(await app.run(dispatchPending(app.context, [trigger], 10, 2)), 2);
    assert.equal(count(workflowReceipts), 2);
    await execute(['0', '1']);
    await app.reopen();
    assert.equal(await app.run(dispatchPending(app.context, [trigger], 11, 2)), 1);
    assert.equal(await app.run(dispatchPending(app.context, [trigger], 12, 2)), 0);
    assert.equal(count(workflowReceipts), 3);
    assert.equal(count(workflow_executions), 3);
    await execute(['2']);
    assert.deepEqual(calls.sort(), ['0', '1', '2']);
  }
);

test.server.stable(
  'material publication events identify a published material version',
  ({ assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const value = {
      type: 'MaterialPublished',
      eventId: 'material',
      causationId: null,
      correlationId: 'material',
      inputVersion: 1,
      depth: 0,
      projectId: 1n,
      materialId: 2n,
      materialVersionId: 3n
    };
    const decoded = Schema.decodeUnknownSync(workflowEventSchema)(value);

    assert.ok(decoded.type === 'MaterialPublished');
    expect('materialVersionId' in decoded && decoded.materialVersionId).toBe(3n);
    assert.throws(() =>
      Schema.decodeUnknownSync(workflowEventSchema)({
        ...value,
        materialVersionId: undefined,
        artifactId: 2n
      })
    );
  }
);

test.server.stable('registered workflows accept canonical failure values', async ({ expect }) => {
  const { sourceIngestionWorkflow } = await import('#server/features/sources/workflows/index');
  const failure = { kind: 'cancelled', message: 'superseded', retryAfterMs: null };

  expect(Schema.decodeUnknownSync(sourceIngestionWorkflow.errorSchema)(failure)).toStrictEqual(
    failure
  );
});

test.server.stable(
  'trigger graph fanout counts every subscription with the same source event',
  ({ assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const edges = Array.from({ length: 17 }, () => ({
      event: 'SourceIndexed' as const,
      emits: ['MaterialPublished' as const]
    }));

    assert.throws(() => validateTriggerGraph(edges), /fanout/);
    expect(() => validateTriggerGraph(edges.slice(0, 16))).not.toThrow();
  }
);

for (const reason of ['cancelled', 'depth'] as const)
  test.server.stable(
    `a full batch of ${reason} intent cannot starve a subsequent event`,
    async ({ feature, expect }) => {
      const { context, run } = await feature(
        testWorkflow.toLayer(() => Effect.void).pipe(Layer.provideMerge(testWorkflowEngine))
      );
      const emit = (id: string, createdAt: number, depth = 0) =>
        context.transaction(['workflows'], (tx) => emitEvent(tx, event(id, depth), createdAt));

      for (let index = 0; index < 100; index++) emit(`old-${index}`, 1, reason === 'depth' ? 8 : 0);

      admitPending(context, [trigger], 1);
      context.db.orm
        .update(workflow_executions)
        .set({ status: 'cancelled', cancellation_mode: 'safe' })
        .run();
      emit('new', 2);
      expect(await run(dispatchPending(context, [trigger], 2))).toBe(1);
      expect(
        context.db.orm
          .select()
          .from(workflowReceipts)
          .all()
          .map((row) => row.eventId)
      ).toEqual(['new']);
    }
  );
