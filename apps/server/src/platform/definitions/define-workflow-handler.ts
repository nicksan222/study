/** @file Combines a versioned native workflow with its execution and event subscriptions. */

import type { StudyError, WorkflowEvent } from '@study/contracts';
import { workflow_executions } from '@study/db';
import { Effect, Schema } from 'effect';
import { WorkflowEngine } from 'effect/workflow';
import type * as Workflow from 'effect/workflow/Workflow';

import { AiWorkload } from '#server/platform/ai/admission';
import { Database } from '#server/platform/database/database';
import {
  asyncContext,
  checkDependencies,
  runAsync
} from '#server/platform/definitions/async-bridge';
import type {
  AsyncContext,
  Dependencies,
  Invocation
} from '#server/platform/definitions/async-bridge';
import {
  defineActivity,
  publicationActivity,
  resumableActivity
} from '#server/platform/definitions/define-activity';
import type { WorkflowConfiguration } from '#server/platform/workflows/configuration';
import type { EventType, Trigger } from '#server/platform/workflows/triggers';

type PayloadEvent<P extends Workflow.AnyStructSchema> = {
  [Event in EventType]: {
    event: Extract<WorkflowEvent, { type: Event }>;
  } extends P['Type']
    ? Event
    : never;
}[EventType];

type WorkflowSubscription<P extends Workflow.AnyStructSchema> = {
  readonly subscription: string;
  readonly event: PayloadEvent<P>;
  readonly emits: readonly EventType[];
  readonly enabled?: () => boolean;
};

function admitExecution(identity: {
  executionId: string;
  tag: string;
  version: number;
  payload: string;
}) {
  return Database.use(({ store }) =>
    Effect.sync(() => {
      store.transaction(['workflows'], (tx) => {
        tx.db.orm
          .insert(workflow_executions)
          .values({
            execution_id: identity.executionId,
            workflow_tag: identity.tag,
            version: identity.version,
            payload: identity.payload,
            status: 'running',
            created_at: BigInt(store.timestampClock.currentTimeMillisUnsafe()),
            updated_at: BigInt(store.timestampClock.currentTimeMillisUnsafe())
          })
          .onConflictDoNothing()
          .run();
      });
    })
  );
}

type StepOptions<S extends Schema.Constraint> = {
  readonly name: string;
  readonly success?: S;
};

/** Context of an async workflow body: dependencies plus durable checkpoints. */
export type WorkflowContext<D extends Dependencies> = AsyncContext<D> & {
  /**
   * Run `work` once as a durable Activity; replay returns its recorded result. `retry:
   * 'resumable'` keeps durable retries and configuration waits around the same checkpoint.
   */
  readonly step: <S extends Schema.Constraint = Schema.Void>(
    options: StepOptions<S> & {
      readonly retry?: 'resumable' | { readonly maxRetries?: number; readonly delayMs?: number };
    },
    work: (context: AsyncContext<D>) => Promise<S['Type']>
  ) => Promise<S['Type']>;
  /** Run `work` as a durable Activity that holds the execution's publication authority. */
  readonly publish: <S extends Schema.Constraint = Schema.Void>(
    options: StepOptions<S>,
    work: (context: AsyncContext<D>) => Promise<S['Type']>
  ) => Promise<S['Type']>;
};

type AsyncHandlerServices<D extends Dependencies> =
  | Effect.Services<D[keyof D]>
  | Database
  | WorkflowConfiguration
  | WorkflowEngine.WorkflowEngine
  | WorkflowEngine.WorkflowInstance;

function workflowContext<D extends Dependencies>(
  invocation: Invocation,
  dependencies: { readonly [K in keyof D]: Effect.Success<D[K]> },
  database: Database['Service']
): WorkflowContext<D> {
  const activity = (work: (context: AsyncContext<D>) => Promise<unknown>) =>
    Effect.provideService(
      runAsync((inner) => work(asyncContext<D>(inner, dependencies))),
      Database,
      database
    );

  return Object.assign(asyncContext<D>(invocation, dependencies), {
    step: (
      options: StepOptions<Schema.Constraint> & {
        readonly retry?: 'resumable' | { readonly maxRetries?: number; readonly delayMs?: number };
      },
      work: (context: AsyncContext<D>) => Promise<unknown>
    ) => {
      const definition = { name: options.name, success: options.success, execute: activity(work) };

      return invocation.run(
        options.retry === undefined
          ? defineActivity(definition)
          : resumableActivity(definition, options.retry === 'resumable' ? undefined : options.retry)
      );
    },
    publish: (
      options: StepOptions<Schema.Constraint>,
      work: (context: AsyncContext<D>) => Promise<unknown>
    ) =>
      invocation.run(
        publicationActivity(database.store, {
          name: options.name,
          success: options.success,
          execute: activity(work)
        })
      )
  }) as WorkflowContext<D>;
}

/**
 * Register native execution and subscriptions with an async body. The body awaits its named
 * dependencies, checkpoints durable work with `step` and publishes with `publish`; `handler` is
 * the bare native execution for engines that register it directly.
 */
export function defineWorkflowHandler<
  const Name extends string,
  P extends Workflow.AnyStructSchema,
  S extends Schema.Top,
  E extends Schema.Top,
  D extends Dependencies
>(
  workflow: Workflow.Workflow<Name, P, S, E> & { readonly version: number },
  options: {
    readonly workload?: 'interactive' | 'bulk';
    readonly uses: D;
    readonly execute: (
      context: WorkflowContext<D>,
      payload: NoInfer<P['Type']>,
      executionId: string
    ) => Promise<NoInfer<S['Type']>>;
    readonly triggers: readonly WorkflowSubscription<NoInfer<P>>[];
  } & (StudyError extends NoInfer<E['Type']> ? unknown : { readonly failure: never })
): ReturnType<typeof registration<Name, P, S, E, AsyncHandlerServices<D>>> & {
  readonly handler: (
    payload: P['Type'],
    executionId?: string
  ) => Effect.Effect<S['Type'], StudyError, AsyncHandlerServices<D>>;
};

/** Register native execution and subscriptions from one versioned workflow definition. */
export function defineWorkflowHandler<
  const Name extends string,
  P extends Workflow.AnyStructSchema,
  S extends Schema.Top,
  E extends Schema.Top,
  R
>(
  workflow: Workflow.Workflow<Name, P, S, E> & { readonly version: number },
  options: {
    readonly workload?: 'interactive' | 'bulk';
    readonly execute: (
      payload: NoInfer<P['Type']>,
      executionId: string
    ) => Effect.Effect<NoInfer<S['Type']>, NoInfer<E['Type']>, R>;
    readonly triggers: readonly WorkflowSubscription<NoInfer<P>>[];
  }
): ReturnType<typeof registration<Name, P, S, E, R>>;

export function defineWorkflowHandler(
  workflow: Workflow.Workflow<string, Workflow.AnyStructSchema, Schema.Top, Schema.Top> & {
    readonly version: number;
  },
  options: {
    readonly workload?: 'interactive' | 'bulk';
    readonly uses?: Dependencies;
    readonly execute: (...args: any[]) => any;
    readonly triggers: readonly WorkflowSubscription<Workflow.AnyStructSchema>[];
  }
) {
  const uses = options.uses;

  if (uses === undefined) return registration(workflow, { ...options, execute: options.execute });

  checkDependencies(uses);
  const handler = (payload: unknown, executionId?: string) =>
    Effect.gen(function* () {
      const dependencies = yield* Effect.all(uses);
      const database = yield* Database;
      const id = executionId ?? (yield* WorkflowEngine.WorkflowInstance).executionId;

      return yield* runAsync((invocation) =>
        options.execute(workflowContext(invocation, dependencies, database), payload, id)
      );
    });

  return Object.assign(registration(workflow, { ...options, execute: handler }), { handler });
}

function registration<
  const Name extends string,
  P extends Workflow.AnyStructSchema,
  S extends Schema.Top,
  E extends Schema.Top,
  R
>(
  workflow: Workflow.Workflow<Name, P, S, E> & { readonly version: number },
  options: {
    readonly workload?: 'interactive' | 'bulk';
    readonly execute: (
      payload: P['Type'],
      executionId: string
    ) => Effect.Effect<S['Type'], E['Type'], R>;
    readonly triggers: readonly WorkflowSubscription<P>[];
  }
) {
  const triggers: readonly Trigger[] = options.triggers.map((trigger) => ({
    ...trigger,
    workflow,
    workflowVersion: workflow.version,
    enabled: trigger.enabled ?? (() => true)
  }));

  return {
    definition: workflow,
    layer: workflow.toLayer((payload, executionId) => {
      const initialize = Schema.encodeEffect(Schema.toCodecJson(workflow.payloadSchema))(
        payload
      ).pipe(
        Effect.orDie,
        Effect.flatMap((encoded) =>
          admitExecution({
            executionId,
            tag: workflow._tag,
            version: workflow.version,
            payload: JSON.stringify(encoded)
          })
        )
      );

      return initialize.pipe(
        Effect.andThen(
          options
            .execute(payload, executionId)
            .pipe(Effect.provideService(AiWorkload, options.workload ?? 'interactive'))
        )
      );
    }),
    triggers
  };
}
