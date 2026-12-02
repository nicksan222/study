/** @file Reconciles durable cancellation against official persisted execution state. */

import { workflow_executions, workflow_retired_executions } from '@study/db';
import { test } from '@study/testing';
import { Effect, Schema, Option, Context, Scope, Exit } from 'effect';
import {
  ClusterSchema,
  EntityAddress,
  EntityId,
  EntityType,
  MessageStorage,
  Sharding
} from 'effect/cluster';
import { DurableDeferred, Workflow, WorkflowEngine } from 'effect/workflow';

import { reconcileCancellation } from '#server/platform/workflows/cancellation';
import { workflowStore, scrubRetiredExecution } from '#server/platform/workflows/store';
import { admitTestExecution } from '#testing/workflow-admission';
import { testWorkflowEngine } from '#testing/workflow-engine';

const workflow = Workflow.make('cancel-recovery-test', {
  payload: { id: Schema.String },
  idempotencyKey: ({ id }) => id
});

for (const accepted of [false, true, 'completed'] as const)
  test.server.stable(
    `cancel intent survives restart with accepted=${accepted} and retirement clears official messages`,
    async ({ feature, expect }) => {
      const app = await feature(testWorkflowEngine);
      const id = 'cancel-recovery';
      let scope = Scope.makeUnsafe();

      admitTestExecution(app.context, workflow, id, { id });

      try {
        if (accepted)
          await app.run(
            Effect.gen(function* () {
              const engine = yield* WorkflowEngine.WorkflowEngine;

              yield* engine.register(workflow, () =>
                accepted === 'completed'
                  ? Effect.void
                  : DurableDeferred.await(DurableDeferred.make('waiting'))
              );
              yield* engine.execute(workflow, {
                executionId: id,
                payload: { id },
                discard: accepted !== 'completed'
              });
            }).pipe(Effect.provideService(Scope.Scope, scope))
          );

        if (accepted === 'completed')
          app.context.db.orm.update(workflow_executions).set({ status: 'completed' }).run();

        workflowStore(app.context).requestCancellation(id, 'unsafe');
        app.context.db.orm
          .insert(workflow_retired_executions)
          .values({ execution_id: id, correlation_id: 'deleted' })
          .run();
        await Effect.runPromise(Scope.close(scope, Exit.void));
        scope = Scope.makeUnsafe();
        await app.reopen();
        const { context } = app;

        await app.run(
          Effect.gen(function* () {
            const engine = yield* WorkflowEngine.WorkflowEngine;

            yield* engine.register(workflow, () =>
              DurableDeferred.await(DurableDeferred.make('waiting'))
            );
            yield* Effect.all(
              [
                reconcileCancellation(context, workflow, id, 'unsafe', true),
                reconcileCancellation(context, workflow, id, 'unsafe', true)
              ],
              { concurrency: 'unbounded' }
            );
            const sharding = yield* Sharding.Sharding;
            const storage = yield* MessageStorage.MessageStorage;
            const entityId = EntityId.make(id);
            const address = EntityAddress.make({
              entityType: EntityType.make(`Workflow/${workflow._tag}`),
              entityId,
              shardId: sharding.getShardId(
                entityId,
                Context.get(workflow.annotations, ClusterSchema.ShardGroup)(entityId)
              )
            });

            expect(
              Option.isNone(yield* storage.requestIdForPrimaryKey({ address, tag: 'run', id: '' }))
            ).toBe(true);
          }).pipe(Effect.timeout('5 seconds'), Effect.provideService(Scope.Scope, scope))
        );
        expect(context.db.orm.select().from(workflow_executions).get()?.status).toBe(
          accepted === 'completed' ? 'completed' : 'cancelled'
        );
        scrubRetiredExecution(context.db, id);
        scrubRetiredExecution(context.db, id);
        expect(workflowStore(context).execution(id)?.status).toBe(
          accepted === 'completed' ? 'completed' : 'cancelled'
        );
      } finally {
        await Effect.runPromise(Scope.close(scope, Exit.void));
      }
    }
  );
