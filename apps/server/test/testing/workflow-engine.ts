/**
 * @file The production workflow engine over the `feature` fixture database, agents for workflow
 * tests, execution waits and the decoded workflow event log.
 */

import { defaultAgentRules } from '@study/contracts';
import type { WorkflowEvent } from '@study/contracts';
import { workflowEvents } from '@study/db';
import {
  agentsLayer,
  Database,
  decodeEvent,
  normalizeError,
  WorkflowConfiguration,
  workflowEngineLayer
} from '@study/server';
import type { AgentsConfig, ServerContext } from '@study/server';
import type { createAiMock, test } from '@study/testing';
import { pollUntil } from '@study/testing/effect';
import { Effect, Layer, Option } from 'effect';
import type { Schema } from 'effect';
import type { Workflow } from 'effect/workflow';
import { WorkflowEngine } from 'effect/workflow';

/** Direct engine tests share one composition with the application instead of rebuilding it. */
export const testWorkflowEngine = Layer.unwrap(
  Database.use(({ store }) => Effect.succeed(workflowEngineLayer(store)))
);

/** Agents over `model` with neutral defaults, under a fixed workflow configuration revision. */
export const testAgents = (config: Pick<AgentsConfig, 'model'> & Partial<AgentsConfig>) =>
  Layer.mergeAll(
    Layer.succeed(WorkflowConfiguration, { revision: Effect.succeed('test') }),
    agentsLayer({
      language: 'en',
      rules: Effect.succeed(defaultAgentRules),
      searchSources: () => Effect.succeed([]),
      ...config
    })
  );

/** The AI mock as an agents model, failing with normalized errors like the real provider. */
export const mockModel =
  (mock: ReturnType<typeof createAiMock>): AgentsConfig['model'] =>
  (tier, call) =>
    mock.runtime.model(tier, call).pipe(Effect.mapError(normalizeError));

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

/** Committed workflow events, decoded in commit order and narrowed to `type` when given. */
export function decodedEvents<T extends WorkflowEvent['type'] = WorkflowEvent['type']>(
  context: ServerContext,
  type?: T
) {
  return context.db.orm
    .select()
    .from(workflowEvents)
    .all()
    .filter((row) => row.payload !== '{}')
    .map((row) => decodeEvent(row.payload))
    .filter((event): event is Extract<WorkflowEvent, { type: T }> =>
      type === undefined ? true : event.type === type
    );
}

/** The first committed `type` event matching `where`, asserted present. */
export function findEvent<T extends WorkflowEvent['type']>(
  assert: test.Assert,
  context: ServerContext,
  type: T,
  where: (event: Extract<WorkflowEvent, { type: T }>) => boolean = () => true
) {
  const event = decodedEvents(context, type).find(where);

  assert.ok(event, `missing ${type}`);

  return event;
}
