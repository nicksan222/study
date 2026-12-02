/**
 * @file A controlled ChatGPT peer over real feature services, native Workflow control and
 * migrated SQLite. Tests choose the remote replies; production Activities, codecs and guards run.
 */
import type {
  materialFlashcardsContentInputSchema,
  pageTransformOutputSchema
} from '@study/contracts';
import { defaultAgentRules } from '@study/contracts';
import type { createTestDatabase } from '@study/db/testing';
import {
  agentsLayer,
  AuthManager,
  cancelExecution,
  createChatGptModel,
  Database,
  WorkflowConfiguration,
  WorkflowControl
} from '@study/server';
import { createTestResources } from '@study/testing/resources';
import { Effect, Layer } from 'effect';
import type { Schema, Scope } from 'effect';
import type { MessageStorage, Sharding } from 'effect/cluster';
import type { Workflow } from 'effect/workflow';
import { WorkflowEngine } from 'effect/workflow';

import { Learning } from '#server/features/learning/index';
import { Materials } from '#server/features/materials/index';
import {
  materialGenerationHandler,
  materialGenerationWorkflow
} from '#server/features/materials/workflows/generation';
import { Notes } from '#server/features/notes/index';
import { noteReplyWorkflow } from '#server/features/notes/workflows/index';
import { Pages } from '#server/features/pages/index';
import {
  pageTransformHandler,
  pageTransformWorkflow
} from '#server/features/pages/workflows/transform';
import { Projects } from '#server/features/projects/index';
import { Recordings } from '#server/features/recordings/index';
import { recordingPostWorkflow } from '#server/features/recordings/workflows/index';
import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';
import {
  sourceCorrectionWorkflow,
  sourceIngestionWorkflow
} from '#server/features/sources/workflows/index';
import { openFeature } from '#testing/feature-host';
import { textResponseEvents, toolResponseEvents } from '#testing/responses';
import { executeAdmitted } from '#testing/workflow-admission';
import { decodedEvents, testWorkflowEngine } from '#testing/workflow-engine';

type Reply =
  | { kind: 'sources'; query: string }
  | {
      kind: 'output';
      output:
        | string
        | typeof pageTransformOutputSchema.Type
        | typeof materialFlashcardsContentInputSchema.Type;
    }
  | { kind: 'transient' };

const domainLayer = Layer.mergeAll(
  Materials.layer,
  Pages.layer,
  Materials.deletionParticipantsLayer({ Learning }),
  Projects.layer,
  Notes.layer,
  Settings.layer,
  Sources.layer,
  Recordings.layer
);

type Domain = Layer.Success<typeof domainLayer> | Database;

type Codec = Schema.Top & { readonly DecodingServices: never; readonly EncodingServices: never };

const cancellable = [
  materialGenerationWorkflow,
  pageTransformWorkflow,
  recordingPostWorkflow,
  noteReplyWorkflow,
  sourceIngestionWorkflow,
  sourceCorrectionWorkflow
];

function respond(reply: Reply | undefined, ordinal: number) {
  if (!reply || reply.kind === 'transient')
    return Response.json(
      { error: { message: 'Controlled unavailable transport' } },
      { status: 503 }
    );

  const events =
    reply.kind === 'sources'
      ? toolResponseEvents({
          type: 'function_call',
          id: `item${ordinal}`,
          call_id: `call${ordinal}`,
          name: 'sources',
          arguments: JSON.stringify({ query: reply.query })
        })
      : textResponseEvents(
          typeof reply.output === 'string' ? reply.output : JSON.stringify(reply.output)
        );
  const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

  return new Response(`${body}data: [DONE]\n\n`, {
    headers: { 'content-type': 'text/event-stream' }
  });
}

export type PageTransformFixture = Awaited<ReturnType<typeof pageTransformFixture>>;

export async function pageTransformFixture(
  databases: (migrationsFolder?: string) => ReturnType<typeof createTestDatabase>
) {
  const resources = createTestResources();

  return openFixture(resources, databases).catch(async (error: unknown) => {
    await resources.close();

    throw error;
  });
}

async function openFixture(
  resources: ReturnType<typeof createTestResources>,
  databases: (migrationsFolder?: string) => ReturnType<typeof createTestDatabase>
) {
  const host = resources.manage(await openFeature(await databases(), domainLayer));
  const bodies: string[] = [];
  const replies: Reply[] = [];
  let beforeResponse: (() => Promise<void>) | undefined;
  const peer = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      bodies.push(await req.text());
      const reply = replies.shift();
      const action = beforeResponse;

      beforeResponse = undefined;
      await action?.();

      return respond(reply, bodies.length);
    }
  });

  resources.defer(() => peer.stop(true));
  const base = `http://127.0.0.1:${peer.port}`;
  const auth = new AuthManager({ issuer: base, saveRefresh: async () => {} });

  resources.defer(() => auth.dispose());
  await auth.replace(
    { subject: 'fixture', clientId: 'fixture', sharing: true, refreshToken: 'fixture' },
    { accessToken: 'fixture', expiresIn: 3600 }
  );
  const model = createChatGptModel({ auth, modelId: 'fixture', baseUrl: base });
  const control = Layer.effect(
    WorkflowControl,
    Effect.gen(function* () {
      const { store } = yield* Database;
      const engine = yield* Effect.context<
        WorkflowEngine.WorkflowEngine | MessageStorage.MessageStorage | Sharding.Sharding
      >();

      return {
        cancel: (input: Parameters<typeof cancelExecution>[2]) =>
          cancelExecution(store, cancellable, input).pipe(Effect.provide(engine))
      };
    })
  );
  /** A fresh production Workflow engine, Workflow control and model agents per call. */
  const engine = Layer.mergeAll(
    control,
    Layer.succeed(WorkflowConfiguration, { revision: Effect.succeed('fixture') }),
    agentsLayer({
      model: () => Effect.succeed(model),
      language: 'en',
      rules: Effect.succeed(defaultAgentRules),
      searchSources: () => Effect.die('Global retrieval is forbidden')
    })
  ).pipe(Layer.provideMerge(testWorkflowEngine));

  type Services = Domain | Layer.Success<typeof engine>;

  /** Run with a fresh production Workflow engine, Workflow control and model agents. */
  const runEngine = <A, E>(effect: Effect.Effect<A, E, Services | Scope.Scope>) =>
    host.run(effect.pipe(Effect.scoped, Effect.provide(engine)));
  const requested = <E extends { readonly type: string; readonly requestId: string }>(
    events: readonly E[],
    requestId: string
  ) => {
    const event = events.findLast((event) => event.requestId === requestId);

    if (!event) throw new Error(`Missing generation request ${requestId}`);

    return event;
  };
  const authoredEvent = (requestId: string) =>
    requested(decodedEvents(host.context, 'PageGenerationRequested'), requestId);
  const event = (requestId: string) =>
    requested(decodedEvents(host.context, 'MaterialGenerationRequested'), requestId);
  /** Register `handler` and run one admitted execution, as the outbox dispatcher would. */
  const execute = <
    Payload extends Workflow.AnyStructSchema & Codec,
    Success extends Codec,
    Failure extends Codec
  >(
    workflow: Workflow.Workflow<string, Payload, Success, Failure>,
    handler: (
      payload: Payload['Type'],
      executionId: string
    ) => Effect.Effect<
      Success['Type'],
      Failure['Type'],
      Services | WorkflowEngine.WorkflowInstance | WorkflowEngine.WorkflowEngine
    >,
    executionId: string,
    payload: Payload['Type']
  ) =>
    runEngine(
      WorkflowEngine.WorkflowEngine.use((engine) => engine.register(workflow, handler)).pipe(
        Effect.andThen(executeAdmitted(workflow, executionId, payload))
      )
    );

  return {
    get context() {
      return host.context;
    },
    bodies,
    replies,
    /** Fresh feature layers over the current database, for callers composing their own layers. */
    domain: () =>
      domainLayer.pipe(Layer.provideMerge(Layer.succeed(Database, { store: host.context }))),
    /** Run against the feature services, scoped to this call. */
    run: <A, E>(effect: Effect.Effect<A, E, Domain | Scope.Scope>) =>
      host.run(Effect.scoped(effect)),
    runEngine,
    executeWorkflow: execute,
    use: host.use,
    beforeResponse(action: () => Promise<void>) {
      beforeResponse = action;
    },
    beforeOutput(action: () => Promise<void>) {
      beforeResponse = async () => {
        beforeResponse = action;
      };
    },
    reopen: host.reopen,
    authoredEvent,
    event,
    execute: (requested: ReturnType<typeof event>, id: string) =>
      execute(materialGenerationWorkflow, materialGenerationHandler, id, { event: requested }),
    executeAuthored: (requested: ReturnType<typeof authoredEvent>, id: string) =>
      execute(pageTransformWorkflow, pageTransformHandler, id, { event: requested }),
    close: resources.close
  };
}
