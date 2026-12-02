/**
 * Runs one guarded test publication as an isolated native Workflow activity, on the ambient
 * engine when the test runtime has one and on a scoped engine over the same database otherwise.
 * Production publication checks are never replaced.
 */

import { failureSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { withPublicationGuard, workflowEngineLayer } from '@study/server';
import type { Database, PublicationGuard, ServerContext } from '@study/server';
import { Effect, Option, Schema, Scope } from 'effect';
import { Activity, Workflow, WorkflowEngine } from 'effect/workflow';

import { admitTestExecution } from '#testing/workflow-admission';

export function withTestPublication(
  context: ServerContext,
  action: Effect.Effect<void, StudyError, Database | PublicationGuard>
) {
  const id = crypto.randomUUID();
  const workflow = Workflow.make(`service-test-publication/${id}`, {
    payload: { id: Schema.String },
    error: failureSchema,
    idempotencyKey: ({ id }) => id
  });
  const execute = Effect.gen(function* () {
    const engine = yield* WorkflowEngine.WorkflowEngine;

    yield* engine.register(workflow, () =>
      Activity.make({
        name: 'publish',
        error: failureSchema,
        execute: withPublicationGuard(context, action)
      })
    );
    admitTestExecution(context, workflow, id, { id });
    yield* engine.execute(workflow, { executionId: id, payload: { id } });
  });

  // An ambient engine keeps the registration in the runtime scope that owns its executions.
  return Effect.all([
    Effect.serviceOption(WorkflowEngine.WorkflowEngine),
    Effect.serviceOption(Scope.Scope)
  ]).pipe(
    Effect.flatMap(([engine, scope]) => {
      if (Option.isNone(engine))
        return execute.pipe(Effect.provide(workflowEngineLayer(context)), Effect.scoped);

      if (Option.isNone(scope))
        return Effect.fail(
          new StudyError('internal', 'Test publication requires the runtime registration scope')
        );

      return execute.pipe(
        Effect.provideService(WorkflowEngine.WorkflowEngine, engine.value),
        Effect.provideService(Scope.Scope, scope.value)
      );
    })
  );
}
