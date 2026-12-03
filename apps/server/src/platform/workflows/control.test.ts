/** @file Exercises native runtime control behavior through real persistence boundaries. */

import { executionIdSchema } from '@study/contracts';
import { test } from '@study/testing';
import { Deferred, Effect, Schema } from 'effect';
import { Activity, Workflow, WorkflowEngine } from 'effect/workflow';

import { admitTestExecution } from '#testing/workflow-admission';
import { testWorkflowEngine } from '#testing/workflow-engine';

import { cancelExecution } from './control.ts';
import { workflowStore } from './store.ts';

test.server.stable(
  'explicit cancellation waits for local provider cleanup before terminal domain state',
  async ({ feature, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { context, run } = await feature(testWorkflowEngine);
    const id = executionIdSchema.make('cancel-provider');
    const workflow = Workflow.make('StudyControlProofV1', {
      payload: { id: Schema.String },
      idempotencyKey: (p) => p.id
    });

    admitTestExecution(context, workflow, id, { id });
    let cleaned = false;

    await run(
      Effect.scoped(
        Effect.gen(function* () {
          const engine = yield* WorkflowEngine.WorkflowEngine;
          const started = yield* Deferred.make<void>();
          const cleanup = Effect.sync(() => {
            cleaned = true;
          });
          const provider = Deferred.succeed(started, undefined).pipe(
            Effect.andThen(Effect.never),
            Effect.ensuring(cleanup)
          );

          yield* engine.register(workflow, () =>
            Activity.make({ name: 'provider', execute: provider })
          );
          yield* engine.execute(workflow, { executionId: id, payload: { id }, discard: true });
          yield* Deferred.await(started);
          yield* cancelExecution(context, [workflow], { id, mode: 'unsafe' });
          assert.isTrue(cleaned);
          assert.equal(workflowStore(context).execution(id)?.status, 'cancelled');
          yield* cancelExecution(context, [workflow], { id, mode: 'unsafe' });
        })
      )
    );
  }
);
