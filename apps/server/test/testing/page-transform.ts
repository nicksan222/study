/**
 * @file A controlled ChatGPT peer over real feature services, native Workflow control and
 * migrated SQLite. Tests choose the remote replies; production Activities, codecs and guards run.
 */
import type {
  materialFlashcardsContentInputSchema,
  pageTransformOutputSchema,
  WorkflowEvent
} from '@study/contracts';
import { defaultAgentRules } from '@study/contracts';
import { eq } from '@study/db';
import * as s from '@study/db';
import type { createTestDatabase } from '@study/db/testing';
import {
  agentsLayer,
  AuthManager,
  cancelExecution,
  createChatGptModel,
  Database,
  decodeEvent,
  promisified,
  ServerContext,
  WorkflowConfiguration,
  WorkflowControl,
  workflowEngineLayer
} from '@study/server';
import type { Promisified } from '@study/server';
import { createTestResources } from '@study/testing/resources';
import { Effect, Layer } from 'effect';
import type { Context, Schema, Scope } from 'effect';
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
import { textResponseEvents, toolResponseEvents } from '#testing/responses';
import { withTestAdmission } from '#testing/workflow-admission';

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
  const location = await databases();
  let context = new ServerContext(await location.open());

  resources.defer(() => context.close());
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
  const domain = () =>
    domainLayer.pipe(Layer.provideMerge(Layer.succeed(Database, { store: context })));
  const services = () => {
    const control = Layer.effect(
      WorkflowControl,
      Effect.map(
        Effect.context<
          WorkflowEngine.WorkflowEngine | MessageStorage.MessageStorage | Sharding.Sharding
        >(),
        (engine) => ({
          cancel: (input: Parameters<typeof cancelExecution>[2]) =>
            cancelExecution(context, cancellable, input).pipe(Effect.provide(engine))
        })
      )
    ).pipe(Layer.provideMerge(workflowEngineLayer(context)));

    return Layer.mergeAll(
      domain(),
      control,
      Layer.succeed(WorkflowConfiguration, { revision: Effect.succeed('fixture') }),
      agentsLayer({
        model: () => Effect.succeed(model),
        language: 'en',
        rules: Effect.succeed(defaultAgentRules),
        searchSources: () => Effect.die('Global retrieval is forbidden')
      })
    );
  };

  type Services = Layer.Success<ReturnType<typeof services>>;

  /** Run against fresh feature services, as each request to the application would. */
  const run = <A, E>(effect: Effect.Effect<A, E, Domain | Scope.Scope>) =>
    Effect.runPromise(effect.pipe(Effect.scoped, Effect.provide(domain())));
  /** Run with a fresh production Workflow engine, Workflow control and model agents. */
  const runEngine = <A, E>(effect: Effect.Effect<A, E, Services | Scope.Scope>) =>
    Effect.runPromise(effect.pipe(Effect.scoped, Effect.provide(services())));
  const requested = <T extends 'PageGenerationRequested' | 'MaterialGenerationRequested'>(
    type: T,
    requestId: string
  ) => {
    const event = context.db.orm
      .select()
      .from(s.workflowEvents)
      .where(eq(s.workflowEvents.type, type))
      .all()
      .filter((row) => row.payload !== '{}')
      .map((row) => decodeEvent(row.payload))
      .findLast((event) => event.type === type && event.requestId === requestId);

    if (event?.type !== type) throw new Error(`Missing ${type} event`);

    return event as Extract<WorkflowEvent, { type: T }>;
  };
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
      Effect.gen(function* () {
        const engine = yield* WorkflowEngine.WorkflowEngine;

        yield* engine.register(workflow, handler);

        return yield* withTestAdmission(
          context,
          workflow,
          executionId,
          payload,
          engine.execute(workflow, { executionId, payload })
        );
      })
    );

  return {
    get context() {
      return context;
    },
    bodies,
    replies,
    domain,
    services,
    run,
    runEngine,
    executeWorkflow: execute,
    /** The service with each Effect-returning operation awaited on fresh feature services. */
    async use<S extends object>(
      key: Context.Key<Layer.Success<typeof domainLayer>, S>
    ): Promise<Promisified<S>> {
      return promisified(await run(key), (effect) =>
        run(effect as Effect.Effect<never, unknown, Domain>)
      );
    },
    beforeResponse(action: () => Promise<void>) {
      beforeResponse = action;
    },
    beforeOutput(action: () => Promise<void>) {
      beforeResponse = async () => {
        beforeResponse = action;
      };
    },
    async reopen() {
      context.close();
      context = new ServerContext(await location.open());
    },
    authoredEvent: (requestId: string) => requested('PageGenerationRequested', requestId),
    event: (requestId: string) => requested('MaterialGenerationRequested', requestId),
    execute: (event: ReturnType<typeof requested<'MaterialGenerationRequested'>>, id: string) =>
      execute(materialGenerationWorkflow, materialGenerationHandler, id, { event }),
    executeAuthored: (event: ReturnType<typeof requested<'PageGenerationRequested'>>, id: string) =>
      execute(pageTransformWorkflow, pageTransformHandler, id, { event }),
    close: resources.close
  };
}
