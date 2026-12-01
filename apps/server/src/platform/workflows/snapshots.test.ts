/** @file Verifies unsupported persisted workflow versions remain durably visible. */

import { eq } from '@study/db';
import { workflow_executions, workflow_retired_executions } from '@study/db';
import { test } from '@study/testing';
import { Clock, Effect, Layer, Option, Schema } from 'effect';
import { TestClock } from 'effect/testing';
import { DurableDeferred, WorkflowEngine } from 'effect/workflow';

import { defineWorkflow } from '#server/platform/definitions/define-workflow';
import { scrubRetiredExecution } from '#server/platform/workflows/store';
import { refreshExecutionSnapshots } from '#server/platform/workflows/triggers';
import { admitTestExecution } from '#testing/workflow-admission';
import { awaitReply, testWorkflowEngine } from '#testing/workflow-engine';

/** A committed timestamp clock held apart from the live clock that runs the engine. */
const timestamps = () =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* TestClock.setTime(42_000);

      return yield* Clock.Clock;
    }).pipe(Effect.provide(TestClock.layer()))
  );

test.server.stable(
  'unsupported workflow versions become durably blocked',
  async ({ feature, expect }) => {
    const app = await feature(testWorkflowEngine, { timestampClock: await timestamps() });
    const { context } = app;
    const unsupported = (execution_id: string, status: 'running' | 'completed') => ({
      execution_id,
      workflow_tag: 'removed/v99',
      version: 99,
      payload: '{}',
      status,
      created_at: 1n,
      updated_at: 1n
    });
    const row = (id: string) =>
      app.context.db.orm
        .select()
        .from(workflow_executions)
        .where(eq(workflow_executions.execution_id, id))
        .get();

    context.db.orm
      .insert(workflow_executions)
      .values([
        unsupported('unsupported', 'running'),
        unsupported('unsupported-retired', 'completed')
      ])
      .run();
    context.db.orm
      .insert(workflow_retired_executions)
      .values({ execution_id: 'unsupported-retired', correlation_id: 'retired' })
      .run();
    await app.run(refreshExecutionSnapshots(context, []));
    expect(row('unsupported')).toMatchObject({
      status: 'blocked',
      blocked_reason: 'unsupported',
      updated_at: 42_000n
    });
    expect(row('unsupported-retired')?.blocked_reason).toBe('unsupported');
    let hints = 0;
    const unsubscribe = context.subscribe(() => hints++);

    await app.run(refreshExecutionSnapshots(context, []));
    unsubscribe();
    expect(hints).toBe(0);
    await app.reopen();
    expect(row('unsupported')?.status).toBe('blocked');
  }
);

test.server.stable(
  'unchanged durable snapshots do not publish hints or keep the worker awake',
  async ({ feature, expect }) => {
    const workflow = defineWorkflow({
      name: 'idle',
      version: 1,
      payload: Schema.Struct({ id: Schema.String }),
      error: Schema.Never,
      success: Schema.Void,
      idempotencyKey: ({ id }) => id
    });
    const { context, run } = await feature(
      workflow
        .toLayer(() => DurableDeferred.await(DurableDeferred.make('idle')))
        .pipe(Layer.provideMerge(testWorkflowEngine)),
      { timestampClock: await timestamps() }
    );
    let hints = 0;
    const unsubscribe = context.subscribe(() => hints++);

    try {
      admitTestExecution(context, workflow, 'idle', { id: 'idle' });
      hints = 0;
      await run(
        Effect.gen(function* () {
          const engine = yield* WorkflowEngine.WorkflowEngine;

          yield* engine.execute(workflow, {
            executionId: 'idle',
            payload: { id: 'idle' },
            discard: true
          });
          yield* awaitReply(workflow, 'idle', 'Suspended');
          yield* refreshExecutionSnapshots(context, [workflow]);
        })
      );
      expect(hints).toBe(1);
      expect(context.db.orm.select().from(workflow_executions).get()).toMatchObject({
        status: 'suspended',
        updated_at: 42_000n
      });
      hints = 0;
      await run(refreshExecutionSnapshots(context, [workflow]));
      await run(refreshExecutionSnapshots(context, [workflow]));
      expect(hints).toBe(0);
    } finally {
      unsubscribe();
    }
  }
);

test.server.stable(
  'restart retires official replies for already completed domain work',
  async ({ feature, expect }) => {
    const workflow = defineWorkflow({
      name: 'completed-retirement',
      version: 1,
      payload: Schema.Struct({ id: Schema.String }),
      success: Schema.String,
      error: Schema.Never,
      idempotencyKey: ({ id }) => id
    });
    let calls = 0;
    const app = await feature(
      workflow
        .toLayer(() =>
          Effect.sync(() => {
            calls++;

            return 'private captured content';
          })
        )
        .pipe(Layer.provideMerge(testWorkflowEngine))
    );

    admitTestExecution(app.context, workflow, 'completed', { id: 'completed' });
    await app.run(
      WorkflowEngine.WorkflowEngine.use((engine) =>
        engine.execute(workflow, { executionId: 'completed', payload: { id: 'completed' } })
      )
    );
    app.context.transaction(['workflows'], (tx) => {
      tx.db.orm
        .update(workflow_executions)
        .set({ status: 'completed' })
        .where(eq(workflow_executions.execution_id, 'completed'))
        .run();
      tx.db.orm
        .insert(workflow_retired_executions)
        .values({ execution_id: 'completed', correlation_id: 'deleted' })
        .run();
      scrubRetiredExecution(tx.db, 'completed');
    });
    await app.reopen();
    await app.run(refreshExecutionSnapshots(app.context, [workflow]));
    const reply = await app.run(
      WorkflowEngine.WorkflowEngine.use((engine) => engine.poll(workflow, 'completed'))
    );

    expect(Option.isNone(reply)).toBe(true);
    expect(calls).toBe(1);
    expect(app.context.db.orm.select().from(workflow_executions).get()?.status).toBe('completed');
  }
);

test.server.stable(
  'retirement between polling and snapshot commit cannot restore private output',
  async ({ feature, expect }) => {
    const workflow = defineWorkflow({
      name: 'poll-retirement',
      version: 1,
      payload: Schema.Struct({ id: Schema.String }),
      success: Schema.String,
      error: Schema.Never,
      idempotencyKey: ({ id }) => id
    });
    const { context, run } = await feature(
      workflow
        .toLayer(() => Effect.succeed('private reply'))
        .pipe(Layer.provideMerge(testWorkflowEngine))
    );
    const id = 'poll-retirement';

    const retireAfterPoll = Effect.sync(() => {
      context.db.orm
        .insert(workflow_retired_executions)
        .values({ execution_id: id, correlation_id: id })
        .run();
      scrubRetiredExecution(context.db, id);
    });

    admitTestExecution(context, workflow, id, { id });
    await run(
      Effect.gen(function* () {
        const engine = yield* WorkflowEngine.WorkflowEngine;

        yield* engine.execute(workflow, { executionId: id, payload: { id } });
        const polling = {
          ...engine,
          poll: (...args: Parameters<typeof engine.poll>) =>
            engine.poll(...args).pipe(
              Effect.tap((reply) => {
                expect(reply).toMatchObject({
                  _tag: 'Some',
                  value: { _tag: 'Complete', exit: { _tag: 'Success', value: 'private reply' } }
                });

                return retireAfterPoll;
              })
            )
        };

        yield* refreshExecutionSnapshots(context, [workflow]).pipe(
          Effect.provideService(WorkflowEngine.WorkflowEngine, polling)
        );
      })
    );
    const row = context.db.orm.select().from(workflow_executions).get();

    expect(row?.result).toBeNull();
    expect(row?.payload).toBe('{}');
  }
);
