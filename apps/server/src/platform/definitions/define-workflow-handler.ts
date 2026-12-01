/** @file Combines a versioned native workflow with its execution and event subscriptions. */

import { StudyError } from '@study/contracts';
import type { ErrorKind, WorkflowEvent } from '@study/contracts';
import { workflow_executions } from '@study/db';
import { Effect, Schema } from 'effect';
import { DurableDeferred, WorkflowEngine } from 'effect/workflow';
import type * as Workflow from 'effect/workflow/Workflow';

import { AiWorkload } from '#server/platform/ai/admission';
import { Database } from '#server/platform/database/database';
import {
  asyncContext,
  checkDependencies,
  isFailure,
  resolveAllUses,
  runAsync,
  runWithin
} from '#server/platform/definitions/async-bridge';
import type {
  AsyncContext,
  Invocation,
  Uses,
  UsesServices
} from '#server/platform/definitions/async-bridge';
import {
  defineActivity,
  publicationActivity,
  resumableActivity
} from '#server/platform/definitions/define-activity';
import type { AgentEnvironment } from '#server/platform/definitions/define-agent';
import { cleanupActivity } from '#server/platform/workflows/cleanup';
import { withPublicationGuard } from '#server/platform/workflows/publication';
import { retryResumableActivity } from '#server/platform/workflows/retry';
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

/** Durable retries and configuration waits around one checkpoint; `'resumable'` uses defaults. */
type Retry = 'resumable' | { readonly maxRetries?: number; readonly delayMs?: number };

/** Context of a `step` body. */
export type StepContext<D extends Uses> = AsyncContext<D> & {
  /** Run `work` holding the execution's publication authority, for commits inside a step. */
  readonly guarded: <T>(work: (context: StepContext<D>) => Promise<T>) => Promise<T>;
  /**
   * Wrap each tool call of a generation in this step. `work` runs inside the tool's own call,
   * so interrupting the tool stops it; `execute(within)` runs the tool as part of `within`,
   * for example inside `guarded`, and defaults to the call's own context.
   */
  readonly toolRunner: (
    work: (
      context: StepContext<D>,
      call: ToolCall,
      execute: (within?: AsyncContext<any>) => Promise<Schema.Json>
    ) => Promise<Schema.Json>
  ) => NonNullable<AgentEnvironment['runTool']>;
};

/** One model tool call that a step's tool runner wraps. */
export type ToolCall = Parameters<NonNullable<AgentEnvironment['runTool']>>[0];

/** Context of an async workflow body: dependencies plus durable checkpoints. */
export type WorkflowContext<D extends Uses> = Omit<AsyncContext<D>, 'protect' | 'defer'> & {
  readonly protect: <T>(work: (context: WorkflowContext<D>) => Promise<T>) => Promise<T>;
  readonly defer: (work: (context: WorkflowContext<D>) => Promise<unknown>) => void;
  /**
   * Run `work` once as a durable Activity; replay returns its recorded result. `retry:
   * 'resumable'` keeps durable retries and configuration waits around the same checkpoint.
   */
  readonly step: <S extends Schema.Constraint = Schema.Void>(
    options: StepOptions<S> & { readonly retry?: Retry },
    work: (context: StepContext<D>) => Promise<S['Type']>
  ) => Promise<S['Type']>;
  /** Run `work` as a durable Activity that holds the execution's publication authority. */
  readonly publish: <S extends Schema.Constraint = Schema.Void>(
    options: StepOptions<S> & { readonly retry?: Retry },
    work: (context: AsyncContext<D>) => Promise<S['Type']>
  ) => Promise<S['Type']>;
  /**
   * Settle a caught failure: rethrow interruption, otherwise run `work` with the failure's
   * kind (`internal` for defects) to completion, ignore its own failure so it cannot hide that
   * kind, and throw a `StudyError` of that kind with `message`.
   */
  readonly settle: (
    error: unknown,
    message: string,
    work: (context: WorkflowContext<D>, kind: ErrorKind) => Promise<unknown>
  ) => Promise<never>;
  /**
   * Run the shared cleanup checkpoint: cancel `executions` through the runtime's
   * `WorkflowControl`, then `publish` under publication authority; failures settle through
   * `settle` and fail with `failureMessage`.
   */
  readonly cleanup: <S extends Schema.Constraint>(options: {
    readonly name: string;
    readonly success: S;
    readonly executions: (context: AsyncContext<D>) => Promise<readonly string[]>;
    readonly publish: (context: AsyncContext<D>) => Promise<NoInfer<S['Type']>>;
    readonly settle: (context: AsyncContext<D>, kind: ErrorKind) => Promise<unknown>;
    readonly failureMessage: string;
  }) => Promise<S['Type']>;
  /** Await or complete durable deferreds; completing one resumes the execution awaiting it. */
  readonly deferred: {
    readonly await: <S extends Schema.Constraint, E extends Schema.Constraint>(
      deferred: DurableDeferred.DurableDeferred<S, E>
    ) => Promise<S['Type']>;
    readonly succeed: <S extends Schema.Constraint, E extends Schema.Constraint>(
      deferred: DurableDeferred.DurableDeferred<S, E>,
      options: { readonly token: DurableDeferred.Token; readonly value: S['Type'] }
    ) => Promise<void>;
    readonly fail: <S extends Schema.Constraint, E extends Schema.Constraint>(
      deferred: DurableDeferred.DurableDeferred<S, E>,
      options: { readonly token: DurableDeferred.Token; readonly error: E['Type'] }
    ) => Promise<void>;
  };
};

/**
 * Services an async handler requires. `WorkflowConfiguration` and `WorkflowControl` are not
 * among them: a `retry` checkpoint reads the configuration and `cleanup` the control from the
 * execution's context when they run, so only engines that run those must provide them.
 */
type AsyncHandlerServices<D extends Uses> =
  | UsesServices<D>
  | Database
  | WorkflowEngine.WorkflowEngine
  | WorkflowEngine.WorkflowInstance;

type Resolved<D extends Uses> = { readonly [K in keyof D]: unknown };

function workflowContext<D extends Uses>(
  invocation: Invocation,
  dependencies: Resolved<D>,
  database: Database['Service']
): WorkflowContext<D> {
  const body = <C>(context: (inner: Invocation) => C, work: (context: C) => Promise<unknown>) =>
    Effect.provideService(
      runAsync((inner) => work(context(inner))),
      Database,
      database
    );
  const plain = (inner: Invocation) => asyncContext<D>(inner, dependencies);
  const step = (inner: Invocation): StepContext<D> =>
    Object.assign(plain(inner), {
      guarded: <T>(work: (context: StepContext<D>) => Promise<T>) =>
        inner.run(withPublicationGuard(database.store, body(step, work))) as Promise<T>,
      toolRunner:
        (
          work: (
            context: StepContext<D>,
            call: ToolCall,
            execute: (within?: AsyncContext<any>) => Promise<Schema.Json>
          ) => Promise<Schema.Json>
        ): NonNullable<AgentEnvironment['runTool']> =>
        (call, execute) =>
          body(step, (context) =>
            work(context, call, (within = context) => runWithin(within, execute))
          ) as Effect.Effect<Schema.Json, StudyError>
    });
  const retried = (
    activity: ReturnType<typeof publicationActivity<Schema.Constraint, unknown>>,
    retry: Retry | undefined
  ) =>
    retry === undefined
      ? activity
      : retryResumableActivity(activity as never, retry === 'resumable' ? undefined : retry);
  const context = asyncContext<D, WorkflowContext<D>>(invocation, dependencies, (inner) =>
    workflowContext<D>(inner, dependencies, database)
  );

  return Object.assign(context, {
    step: (
      options: StepOptions<Schema.Constraint> & { readonly retry?: Retry },
      work: (context: StepContext<D>) => Promise<unknown>
    ) => {
      const definition = {
        name: options.name,
        success: options.success,
        execute: body(step, work)
      };

      return invocation.run(
        options.retry === undefined
          ? defineActivity(definition)
          : resumableActivity(definition, options.retry === 'resumable' ? undefined : options.retry)
      );
    },
    publish: (
      options: StepOptions<Schema.Constraint> & { readonly retry?: Retry },
      work: (context: AsyncContext<D>) => Promise<unknown>
    ) =>
      invocation.run(
        retried(
          publicationActivity(database.store, {
            name: options.name,
            success: options.success,
            execute: body(plain, work)
          }),
          options.retry
        )
      ),
    settle: async (
      error: unknown,
      message: string,
      work: (context: WorkflowContext<D>, kind: ErrorKind) => Promise<unknown>
    ) => {
      if (invocation.dead) throw error;

      const kind = isFailure(error) ? error.kind : 'internal';

      try {
        await context.protect((inner) => work(inner, kind));
      } catch {
        // Settlement failure must not hide the original failure kind.
      }

      throw new StudyError(kind, message);
    },
    cleanup: (options: {
      readonly name: string;
      readonly success: Schema.Constraint;
      readonly executions: (context: AsyncContext<D>) => Promise<readonly string[]>;
      readonly publish: (context: AsyncContext<D>) => Promise<unknown>;
      readonly settle: (context: AsyncContext<D>, kind: ErrorKind) => Promise<unknown>;
      readonly failureMessage: string;
    }) =>
      invocation.run(
        cleanupActivity(database.store, {
          name: options.name,
          success: options.success,
          executions: body(plain, options.executions) as Effect.Effect<
            readonly string[],
            StudyError
          >,
          publish: body(plain, options.publish),
          settle: (kind) => body(plain, (inner) => options.settle(inner, kind)),
          failureMessage: options.failureMessage
        })
      ),
    deferred: {
      await: (deferred: DurableDeferred.DurableDeferred<Schema.Constraint, Schema.Constraint>) =>
        invocation.run(DurableDeferred.await(deferred)),
      succeed: (
        deferred: DurableDeferred.DurableDeferred<Schema.Constraint, Schema.Constraint>,
        options: { readonly token: DurableDeferred.Token; readonly value: unknown }
      ) => invocation.run(DurableDeferred.succeed(deferred, options)),
      fail: (
        deferred: DurableDeferred.DurableDeferred<Schema.Constraint, Schema.Constraint>,
        options: { readonly token: DurableDeferred.Token; readonly error: unknown }
      ) => invocation.run(DurableDeferred.fail(deferred, options))
    }
  });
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
  D extends Uses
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
    readonly uses?: Uses;
    readonly execute: (...args: any[]) => any;
    readonly triggers: readonly WorkflowSubscription<Workflow.AnyStructSchema>[];
  }
) {
  const uses = options.uses;

  if (uses === undefined) return registration(workflow, { ...options, execute: options.execute });

  checkDependencies(uses);
  const handler = (payload: unknown, executionId?: string) =>
    Effect.gen(function* () {
      const dependencies = yield* resolveAllUses(uses);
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
