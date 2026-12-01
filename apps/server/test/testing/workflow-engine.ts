/** @file The production workflow engine over the `feature` fixture database, and execution waits. */

import { Database, workflowEngineLayer } from '@study/server';
import { pollUntil } from '@study/testing/effect';
import { Effect, Layer, Option } from 'effect';
import type { Schema } from 'effect';
import type { Workflow } from 'effect/workflow';
import { WorkflowEngine } from 'effect/workflow';

/** Direct engine tests share one composition with the application instead of rebuilding it. */
export const testWorkflowEngine = Layer.unwrap(
  Database.use(({ store }) => Effect.succeed(workflowEngineLayer(store)))
);

/** The official reply once the execution reaches `state`, bounded like other fixture waits. */
export function awaitReply<
  Payload extends Workflow.AnyStructSchema,
  Success extends Schema.Top,
  Error extends Schema.Top
>(
  workflow: Workflow.Workflow<string, Payload, Success, Error>,
  id: string,
  state: 'Suspended' | 'Complete'
) {
  return WorkflowEngine.WorkflowEngine.use((engine) =>
    pollUntil(
      engine.poll(workflow, id),
      (reply) => Option.isSome(reply) && reply.value._tag === state,
      { attempts: 1000, interval: '5 millis', message: `Workflow ${id} did not reach ${state}` }
    )
  ).pipe(Effect.map(Option.getOrThrow));
}

/** A `workflows.executions` page holding exactly one durable configuration wait. */
export const hasOneConfigurationWait = ({
  items
}: {
  readonly items: readonly { readonly configurationWaitReason: string | null }[];
}) => items.filter((item) => item.configurationWaitReason !== null).length === 1;
