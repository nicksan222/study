/** @file Verifies configuration waits persist across SQLite reopen and retry only after the opaque configuration revision changes. It also exercises changes racing with failures and cancellation of waiting executions. */

import { failureSchema, StudyError } from '@study/contracts';
import { executionIdSchema } from '@study/contracts';
import type { ErrorKind, ExecutionId, ExecutionsInput } from '@study/contracts';
import { eq, sql } from '@study/db';
import { workflow_configuration_waits, workflow_executions } from '@study/db';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';
import { Activity, Workflow, WorkflowEngine } from 'effect/workflow';

import { WorkflowsStore } from '#server/features/workflows/store/index';
import { transaction } from '#server/platform/definitions/define-store';
import {
  notifyConfigurationChanged,
  WorkflowConfiguration
} from '#server/platform/workflows/configuration';
import { retryResumableActivity } from '#server/platform/workflows/retry';
import { admitTestExecution, seedExecution } from '#testing/workflow-admission';
import { awaitReply, testWorkflowEngine } from '#testing/workflow-engine';

/** Execution reads, each in its own transaction like the workflows service. */
const executionReads = {
  execution: (id: ExecutionId) => transaction((tx) => tx.store(WorkflowsStore).execution(id)),
  executions: (input: ExecutionsInput) =>
    transaction((tx) => tx.store(WorkflowsStore).executions(input))
};

const configured = (revision: () => string) =>
  Layer.mergeAll(
    testWorkflowEngine,
    Layer.succeed(WorkflowConfiguration, { revision: Effect.sync(revision) })
  );

const retryable = (name: string) =>
  Workflow.make(name, {
    payload: { id: Schema.String },
    success: Schema.Number,
    error: failureSchema,
    idempotencyKey: ({ id }) => id
  });

/** An activity that fails with `kind` while `failing()` holds and otherwise returns its call count. */
function counted(name: string, kind: ErrorKind, failing: () => boolean) {
  let calls = 0;
  const activity = Activity.make({
    name,
    success: Schema.Number,
    error: failureSchema,
    execute: Effect.suspend(() => {
      calls++;

      return failing()
        ? Effect.fail(new StudyError(kind, 'Setup required'))
        : Effect.succeed(calls);
    })
  });

  return { activity, calls: () => calls };
}

for (const kind of ['auth', 'config', 'model_unavailable'] as const)
  test.server.stable(
    `${kind} configuration waits survive reopening and retry only when the fingerprint changes`,
    async ({ feature, assert: assertions }) => {
      const assert: test.Assert = assertions;
      let revision = 'before';
      const workflow = retryable('configuration-retry-test');
      const { activity, calls } = counted('paid-operation', kind, () => revision === 'before');
      const app = await feature(configured(() => revision));
      const waits = () => app.context.db.orm.select().from(workflow_configuration_waits).all();
      const id = 'configuration-run';

      await app.run(
        Effect.gen(function* () {
          const engine = yield* WorkflowEngine.WorkflowEngine;

          yield* engine.register(workflow, () => retryResumableActivity(activity));
          admitTestExecution(app.context, workflow, id, { id: 'one' });
          yield* engine.execute(workflow, {
            executionId: id,
            payload: { id: 'one' },
            discard: true
          });
          yield* awaitReply(workflow, id, 'Suspended');
          app.context.db.orm.update(workflow_executions).set({ status: 'suspended' }).run();
          assert.strictEqual(calls(), 1);
          assert.throws(() =>
            app.context.db.orm.run(
              sql`UPDATE workflow_configuration_waits SET reason = ${'unknown-reason'}`
            )
          );
          assert.strictEqual(waits()[0]?.reason, kind);
          assert.strictEqual(yield* notifyConfigurationChanged(app.context, engine, revision), 0);
          assert.strictEqual(calls(), 1);
          assert.strictEqual(waits().length, 1);
        }).pipe(Effect.scoped)
      );
      await app.reopen();
      revision = 'after';
      await app.run(
        Effect.gen(function* () {
          const { context } = app;
          const engine = yield* WorkflowEngine.WorkflowEngine;
          const store = executionReads;
          const execution = executionIdSchema.make(id);

          context.db.orm.update(workflow_configuration_waits).set({ reason: null }).run();
          assert.strictEqual((yield* store.execution(execution)).configurationWaitReason, null);
          context.db.orm.update(workflow_configuration_waits).set({ reason: kind }).run();
          context.db.orm
            .insert(workflow_configuration_waits)
            .values({ execution_id: id, deferred_name: 'legacy', observed_revision: 'before' })
            .run();
          assert.strictEqual((yield* store.execution(execution)).configurationWaitReason, kind);
          context.db.orm
            .delete(workflow_configuration_waits)
            .where(eq(workflow_configuration_waits.deferred_name, 'legacy'))
            .run();
          assert.strictEqual((yield* store.execution(execution)).configurationWaitReason, kind);
          assert.strictEqual(
            (yield* store.executions({ limit: 10 }))[0]?.configurationWaitReason,
            kind
          );

          yield* engine.register(workflow, () => retryResumableActivity(activity));
          assert.strictEqual(yield* notifyConfigurationChanged(context, engine, revision), 1);
          yield* awaitReply(workflow, id, 'Complete');
          assert.strictEqual(calls(), 2);
          assert.strictEqual((yield* store.execution(execution)).configurationWaitReason, null);
          assert.strictEqual(waits().length, 0);
        }).pipe(Effect.scoped)
      );
    }
  );

test.server.stable(
  'configuration changes during a failed call are retained, and cancelled waits never retry',
  async ({ feature, assert: assertions }) => {
    const assert: test.Assert = assertions;
    let revision = 'before';
    let ready = false;
    const workflow = retryable('configuration-race-test');
    const { activity, calls } = counted('operation', 'config', () => {
      if (!ready) revision = 'changed-during-call';

      return !ready;
    });
    const app = await feature(configured(() => revision));
    const { context } = app;

    await app.run(
      Effect.gen(function* () {
        const engine = yield* WorkflowEngine.WorkflowEngine;
        const start = (id: string) => {
          admitTestExecution(context, workflow, id, { id });

          return engine.execute(workflow, { executionId: id, payload: { id }, discard: true });
        };

        yield* engine.register(workflow, () => retryResumableActivity(activity));
        yield* start('race');
        yield* awaitReply(workflow, 'race', 'Suspended');
        ready = true;
        assert.strictEqual(yield* notifyConfigurationChanged(context, engine, revision), 1);
        yield* awaitReply(workflow, 'race', 'Complete');
        assert.strictEqual(calls(), 2);

        ready = false;
        yield* start('cancel');
        yield* awaitReply(workflow, 'cancel', 'Suspended');
        yield* engine.interrupt(workflow, 'cancel');
        ready = true;
        revision = 'after-cancellation';
        yield* notifyConfigurationChanged(context, engine, revision);
        yield* awaitReply(workflow, 'cancel', 'Complete');
        assert.strictEqual(calls(), 3);
        assert.strictEqual(
          context.db.orm.select().from(workflow_configuration_waits).all().length,
          0
        );
        assert.ok(
          context.db.orm
            .select()
            .from(workflow_executions)
            .all()
            .find((row) => row.execution_id === 'cancel')?.cancellation_mode === null
        );
      }).pipe(Effect.scoped)
    );
  }
);

for (const kind of ['invalid_input', 'transient'] as const) {
  test.server.stable(
    `${kind} failures respect terminal classification and durable retry limits`,
    async ({ feature, assert: assertions }) => {
      const assert: test.Assert = assertions;
      const workflow = retryable(`retry-limit-${kind}`);
      const { activity, calls } = counted('failing', kind, () => true);
      const app = await feature(configured(() => 'fixed'));

      await app.run(
        Effect.gen(function* () {
          const engine = yield* WorkflowEngine.WorkflowEngine;

          yield* engine.register(workflow, () =>
            retryResumableActivity(activity, { maxRetries: 2, delayMs: 1 })
          );
          admitTestExecution(app.context, workflow, 'limit', { id: 'limit' });
          yield* engine.execute(workflow, {
            executionId: 'limit',
            payload: { id: 'limit' },
            discard: true
          });
          yield* awaitReply(workflow, 'limit', 'Complete');
          assert.strictEqual(calls(), kind === 'transient' ? 3 : 1);
        }).pipe(Effect.scoped)
      );
    }
  );
}

test.server.stable(
  'configuration reasons stay correlated to their own execution in detail and lists',
  async ({ feature, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { context, run } = await feature(Layer.empty);
    const first = executionIdSchema.make('configuration-first');
    const second = executionIdSchema.make('configuration-second');
    const wait = (execution_id: string, reason: 'auth' | 'config') =>
      context.db.orm
        .insert(workflow_configuration_waits)
        .values({ execution_id, deferred_name: 'setup', observed_revision: 'before', reason })
        .run();

    for (const id of [first, second])
      seedExecution(context.db, id, {
        tag: 'configuration-correlation-test',
        status: 'suspended',
        at: 1n
      });

    wait(first, 'auth');

    await run(
      Effect.gen(function* () {
        const store = executionReads;
        const reasons = function* () {
          const listed = yield* store.executions({ limit: 10 });

          return [
            (yield* store.execution(first)).configurationWaitReason,
            (yield* store.execution(second)).configurationWaitReason,
            listed.find((row) => row.id === first)?.configurationWaitReason,
            listed.find((row) => row.id === second)?.configurationWaitReason
          ];
        };

        assert.deepEqual(yield* reasons(), ['auth', null, 'auth', null]);
        wait(second, 'config');
        assert.deepEqual(yield* reasons(), ['auth', 'config', 'auth', 'config']);
      }).pipe(Effect.scoped)
    );
  }
);

for (const { name, maxRetries, calls: expected } of [
  {
    name: 'configuration revisions cannot exceed the total activity attempt bound',
    maxRetries: 2,
    calls: 3
  },
  {
    name: 'configuration revision changes exhaust the bounded total attempt budget',
    maxRetries: 1,
    calls: 2
  }
])
  test.server.stable(name, async ({ feature, pollUntil, assert: assertions }) => {
    const assert: test.Assert = assertions;
    let revision = 0;
    const workflow = retryable(`configuration-attempt-bound-${maxRetries}`);
    const { activity, calls } = counted('always-needs-setup', 'config', () => true);
    const app = await feature(configured(() => String(revision)));
    const { context } = app;
    const id = 'bounded-config';

    admitTestExecution(context, workflow, id, { id });
    await app.run(
      Effect.gen(function* () {
        const engine = yield* WorkflowEngine.WorkflowEngine;

        yield* engine.register(workflow, () => retryResumableActivity(activity, { maxRetries }));
        yield* engine.execute(workflow, { executionId: id, payload: { id }, discard: true });

        for (let next = 1; next <= maxRetries; next++) {
          yield* pollUntil(
            Effect.sync(() => context.db.orm.select().from(workflow_configuration_waits).get()),
            (row) => row !== undefined,
            { attempts: 1000, interval: '5 millis', message: 'Configuration wait not recorded' }
          );
          revision = next;
          yield* notifyConfigurationChanged(context, engine, String(revision));
        }

        yield* awaitReply(workflow, id, 'Complete');
        assert.strictEqual(calls(), expected);
        yield* notifyConfigurationChanged(context, engine, 'changed-again');
        assert.strictEqual(calls(), expected);
      }).pipe(Effect.scoped)
    );
  });

test.server.stable(
  'local AI saturation uses durable waits without exhausting provider retry budget',
  async ({ feature, assert: assertions }) => {
    const assert: test.Assert = assertions;
    let attempts = 0;
    const workflow = retryable('capacity-wait-test');
    const activity = Activity.make({
      name: 'capacity-operation',
      success: Schema.Number,
      error: failureSchema,
      execute: Effect.suspend(() =>
        ++attempts <= 5
          ? Effect.fail(
              new StudyError('rate_limited', 'Capacity full', { resource: 'ai_capacity' })
            )
          : Effect.succeed(attempts)
      )
    });
    const app = await feature(
      workflow
        .toLayer(() => retryResumableActivity(activity, { maxRetries: 0, delayMs: 1 }))
        .pipe(Layer.provideMerge(configured(() => 'capacity')))
    );

    admitTestExecution(app.context, workflow, 'capacity', { id: 'capacity' });
    const result = await app.run(
      WorkflowEngine.WorkflowEngine.use((engine) =>
        engine.execute(workflow, { executionId: 'capacity', payload: { id: 'capacity' } })
      )
    );

    assert.strictEqual(result, 6);
    assert.strictEqual(attempts, 6);
  }
);
