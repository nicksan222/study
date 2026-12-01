/** @file Tests workflow registration, subscriptions, native execution and the async workflow context against SQLite. */

import {
  failureSchema,
  sourceIndexedSchema,
  sourceDeletedSchema,
  StudyError,
  workflowEventSchema
} from '@study/contracts';
import type { ErrorKind } from '@study/contracts';
import { sql, workflowReceipts } from '@study/db';
import { test } from '@study/testing';
import { Cause, Context, Effect, Exit, Layer, Result, Schedule, Schema } from 'effect';
import type { Scope } from 'effect';
import { TestClock } from 'effect/testing';
import { DurableDeferred, WorkflowEngine } from 'effect/workflow';
import type { Workflow } from 'effect/workflow';

import { ServerContext } from '#server/platform/database/context';
import { Database } from '#server/platform/database/database';
import { asyncOperation } from '#server/platform/definitions/define-service';
import { defineStore, storeMutation } from '#server/platform/definitions/define-store';
import type { Transaction } from '#server/platform/definitions/define-store';
import { defineWorkflow } from '#server/platform/definitions/define-workflow';
import { defineWorkflowHandler } from '#server/platform/definitions/define-workflow-handler';
import { WorkflowConfiguration } from '#server/platform/workflows/configuration';
import { WorkflowControl } from '#server/platform/workflows/control';
import { workflowEngineLayer } from '#server/platform/workflows/engine';
import { workflowExecution } from '#server/platform/workflows/execution';
import { workflowStore } from '#server/platform/workflows/store';
import { dispatchPending } from '#server/platform/workflows/triggers';

const workflow = defineWorkflow({
  name: 'test-registration',
  version: 3,
  payload: Schema.Struct({ event: workflowEventSchema }),
  success: Schema.Void,
  error: Schema.Never,
  idempotencyKey: ({ event }) => event.eventId
});

test.server.stable(
  'registration retains native definition, derived version and independent subscriptions',
  ({ assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    let enabled = false;
    let calls = 0;
    const policy = () => {
      calls++;

      return enabled;
    };
    const registration = defineWorkflowHandler(workflow, {
      execute: () => Effect.void,
      triggers: [
        { subscription: 'test-a', event: 'SourceIndexed', emits: [], enabled: policy },
        { subscription: 'test-b', event: 'SourceDeleted', emits: ['SourceIndexed'] }
      ]
    });

    assert.strictEqual(registration.definition, workflow);
    assert.strictEqual(calls, 0);
    assert.strictEqual(registration.triggers[0]!.workflow, workflow);
    assert.strictEqual(registration.triggers[0]!.workflowVersion, 3);
    assert.ok(registration.triggers[0]!.subscription === 'test-a');
    assert.ok(registration.triggers[1]!.subscription === 'test-b');
    expect(registration.triggers[1]!.emits).toStrictEqual(['SourceIndexed']);
    assert.ok(registration.triggers[0]!.enabled() === false);
    enabled = true;
    assert.ok(registration.triggers[0]!.enabled() === true);
    assert.strictEqual(calls, 2);
    assert.ok(registration.triggers[1]!.enabled() === true);
  }
);

class Requirement extends Context.Service<Requirement, string>()('test/WorkflowRequirement') {}

class Decoding extends Context.Service<Decoding, string>()('test/WorkflowDecoding') {}

class Encoding extends Context.Service<Encoding, string>()('test/WorkflowEncoding') {}

function typeAssertions() {
  const narrowed = defineWorkflow({
    name: 'test-narrow-registration',
    version: 2,
    payload: Schema.Struct({ event: sourceIndexedSchema }),
    success: Schema.String,
    error: Schema.String,
    idempotencyKey: ({ event }) => event.eventId
  });
  const valid = { subscription: 'typed', event: 'SourceIndexed', emits: [] } as const;

  defineWorkflowHandler(narrowed, {
    // @ts-expect-error payload must match the canonical workflow
    execute: (_payload: number) => Effect.succeed(''),
    triggers: [valid]
  });
  defineWorkflowHandler(narrowed, {
    // @ts-expect-error success must match the native schema
    execute: () => Effect.succeed(1),
    triggers: [valid]
  });
  defineWorkflowHandler(narrowed, {
    // @ts-expect-error errors must match the native schema
    execute: () => Effect.fail(1),
    triggers: [valid]
  });
  defineWorkflowHandler(narrowed, {
    execute: () => Effect.succeed(''),
    // @ts-expect-error a deleted event cannot populate the indexed payload
    triggers: [{ ...valid, event: 'SourceDeleted' }]
  });
  defineWorkflowHandler(narrowed, {
    execute: () => Effect.succeed(''),
    // @ts-expect-error enabled policies return booleans synchronously
    triggers: [{ ...valid, enabled: async () => true }]
  });
  const incompatibleUnion: 'SourceIndexed' | 'SourceDeleted' =
    Math.random() > 0.5 ? 'SourceIndexed' : 'SourceDeleted';

  defineWorkflowHandler(narrowed, {
    execute: () => Effect.succeed(''),
    // @ts-expect-error every event in a subscription union must fit the payload
    triggers: [{ ...valid, event: incompatibleUnion }]
  });
  const union = defineWorkflow({
    name: 'test-union-registration',
    version: 1,
    payload: Schema.Struct({ event: Schema.Union([sourceIndexedSchema, sourceDeletedSchema]) }),
    success: Schema.Void,
    error: Schema.Never,
    idempotencyKey: ({ event }) => event.eventId
  });

  defineWorkflowHandler(union, {
    execute: () => Effect.void,
    triggers: [{ ...valid, event: incompatibleUnion }]
  });
  const extraPayload = defineWorkflow({
    name: 'test-required-input',
    version: 1,
    payload: Schema.Struct({ event: sourceIndexedSchema, required: Schema.String }),
    success: Schema.Void,
    error: Schema.Never,
    idempotencyKey: ({ event }) => event.eventId
  });

  defineWorkflowHandler(extraPayload, {
    execute: () => Effect.void,
    // @ts-expect-error dispatch only supplies the event, not additional required fields
    triggers: [valid]
  });
  const codec = Schema.String as Schema.Codec<string, string, Decoding, Encoding>;
  const codecWorkflow = defineWorkflow({
    name: 'test-codec-services',
    version: 1,
    payload: Schema.Struct({ id: codec }),
    success: codec,
    error: codec,
    idempotencyKey: ({ id }) => id
  });
  const codecRegistration = defineWorkflowHandler(codecWorkflow, {
    execute: ({ id }) => Effect.succeed(id),
    triggers: []
  });
  const codecExact: Layer.Layer<
    never,
    never,
    Database | WorkflowEngine.WorkflowEngine | Decoding | Encoding
  > = codecRegistration.layer;
  // @ts-expect-error encoding services are retained by native registration
  const missingEncoding: Layer.Layer<
    never,
    never,
    Database | WorkflowEngine.WorkflowEngine | Decoding
  > = codecRegistration.layer;
  // @ts-expect-error decoding services are retained by native registration
  const missingDecoding: Layer.Layer<
    never,
    never,
    Database | WorkflowEngine.WorkflowEngine | Encoding
  > = codecRegistration.layer;
  const execute = () =>
    Effect.void as Effect.Effect<
      void,
      never,
      | Requirement
      | Scope.Scope
      | WorkflowEngine.WorkflowEngine
      | WorkflowEngine.WorkflowInstance
      | Workflow.Execution<typeof workflow._tag>
    >;
  const native = workflow.toLayer(execute);
  const registration = defineWorkflowHandler(workflow, { execute, triggers: [] });
  const exact: Layer.Layer<
    never,
    never,
    Database | Database | Requirement | WorkflowEngine.WorkflowEngine
  > = registration.layer;
  const reverse: typeof registration.layer = native;
  const nativeRequirements: Layer.Layer<
    never,
    never,
    Database | Requirement | WorkflowEngine.WorkflowEngine
  > = registration.layer;
  // @ts-expect-error application dependencies remain required
  const missingRequirement: Layer.Layer<never, never, WorkflowEngine.WorkflowEngine> =
    registration.layer;

  const failing = defineWorkflow({
    name: 'test-async-registration',
    version: 1,
    payload: Schema.Struct({ event: workflowEventSchema }),
    success: Schema.Void,
    error: failureSchema,
    idempotencyKey: ({ event }) => event.eventId
  });
  const asyncRegistration = defineWorkflowHandler(failing, {
    uses: { requirement: Requirement },
    execute: async () => {},
    triggers: []
  });
  // Resumable steps read WorkflowConfiguration when they run; handlers do not require it.
  const asyncExact: Layer.Layer<
    never,
    never,
    Database | Requirement | WorkflowEngine.WorkflowEngine
  > = asyncRegistration.layer;

  // @ts-expect-error metadata is immutable
  workflow.version = 4;

  return {
    exact,
    reverse,
    nativeRequirements,
    missingRequirement,
    codecExact,
    missingEncoding,
    missingDecoding,
    asyncExact
  };
}

void typeAssertions;

const event = (id: string) =>
  Schema.decodeUnknownSync(workflowEventSchema)({
    type: 'SourceIndexed',
    eventId: id,
    causationId: null,
    correlationId: id,
    inputVersion: 1,
    depth: 0,
    projectId: 1n,
    sourceId: 2n,
    documentId: 3n
  });

test.server.stable(
  'registration preserves dispatch duplicate subscription and synchronous policy validation',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());
    const subscription = { subscription: 'duplicate', event: 'SourceIndexed', emits: [] } as const;
    const duplicates = defineWorkflowHandler(workflow, {
      execute: () => Effect.void,
      triggers: [subscription, subscription]
    });
    const asynchronous = defineWorkflowHandler(workflow, {
      execute: () => Effect.void,
      triggers: [
        {
          ...subscription,
          enabled: () => Promise.resolve(true) as unknown as boolean
        }
      ]
    });

    try {
      await expect(
        Effect.runPromise(
          dispatchPending(context, duplicates.triggers, 1).pipe(
            Effect.provide(workflowEngineLayer(context))
          )
        )
      ).rejects.toThrow('duplicate subscription');
      await expect(
        Effect.runPromise(
          dispatchPending(context, asynchronous.triggers, 1).pipe(
            Effect.provide(workflowEngineLayer(context))
          )
        )
      ).rejects.toThrow('boolean synchronously');
      assert.strictEqual(context.db.orm.select().from(workflowReceipts).all().length, 0);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'reused registrations resolve each engine environment and preserve execution scopes',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const observed: string[] = [];
    let releases = 0;
    const release = Effect.sync(() => {
      releases++;
    });
    const registration = defineWorkflowHandler(workflow, {
      execute: () =>
        Effect.gen(function* () {
          const value = yield* Requirement;

          yield* Effect.acquireRelease(Effect.void, () => release);
          observed.push(value);
        }),
      triggers: []
    });

    for (const value of ['first', 'second']) {
      const location = await databases();
      const context = new ServerContext(await location.open());

      try {
        await Effect.runPromise(
          Effect.scoped(
            workflow
              .execute({ event: event(value) })
              .pipe(
                Effect.provide(registration.layer),
                Effect.provideService(Database, { store: context }),
                Effect.provideService(Requirement, value),
                Effect.provide(workflowEngineLayer(context))
              )
          )
        );
      } finally {
        context.close();
        await location.cleanup();
      }
    }

    expect(observed).toStrictEqual(['first', 'second']);
    assert.strictEqual(releases, 2);
  }
);

const marks = defineStore({
  name: 'test/WorkflowContextMarks',
  entity: { singular: 'mark', plural: 'marks' },

  make: ({ db }) => ({
    queries: {},
    mutations: {
      insert: storeMutation({
        changes: ['settings'],
        input: Schema.String,
        output: Schema.String,
        run: (key) => {
          db.orm.run(
            sql`INSERT INTO preferences (scope, key, value) VALUES ('workflow', ${key}, 'null')`
          );

          return key;
        }
      })
    }
  })
});

/** Records `key` in the marks store inside an atomic block. */
const mark = (key: string) => (tx: Transaction) => tx.store(marks).insert(key);

function labelled(name: string) {
  return defineWorkflow({
    name,
    version: 1,
    payload: Schema.Struct({ label: Schema.String }),
    success: Schema.String,
    error: failureSchema,
    idempotencyKey: ({ label }) => label
  });
}

const recorded = (context: ServerContext) =>
  context.db.orm
    .all<{ key: string }>(sql`SELECT key FROM preferences WHERE scope = 'workflow' ORDER BY key`)
    .map(({ key }) => key);

/** Run `program` on the memory engine with real SQLite, a TestClock and the given registrations. */
async function onMemoryEngine<A>(
  location: {
    readonly open: () => Promise<ConstructorParameters<typeof ServerContext>[0]>;
    readonly cleanup: () => Promise<unknown>;
  },
  layers: Layer.Layer<never, never, Database | WorkflowEngine.WorkflowEngine>,
  program: Effect.Effect<A, unknown, WorkflowEngine.WorkflowEngine>,
  control: WorkflowControl['Service'] = { cancel: () => Effect.void }
) {
  const context = new ServerContext(await location.open());

  try {
    const value = await Effect.runPromise(
      Effect.scoped(
        program.pipe(
          Effect.provide(layers),
          Effect.provide(WorkflowEngine.layerMemory),
          Effect.provideService(Database, { store: context }),
          Effect.provideService(WorkflowConfiguration, { revision: Effect.succeed('fixed') }),
          Effect.provideService(WorkflowControl, control),
          Effect.provide(TestClock.layer())
        )
      )
    );

    return { value, rows: recorded(context) };
  } finally {
    context.close();
    await location.cleanup();
  }
}

const failureOf = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;

test.server.stable(
  'workflow context reads the clock, commits guarded steps and retries publication durably',
  async ({ databases, expect }) => {
    const times: number[] = [];
    let attempts = 0;
    const published = labelled('test-context-publish');
    const registration = defineWorkflowHandler(published, {
      uses: {},
      execute: async ({ now, step, publish }, { label }, executionId) => {
        times.push(now());
        await step({ name: 'guarded' }, ({ guarded }) =>
          guarded(async ({ atomic }) => {
            atomic(mark(`${label}-step`));
          })
        );
        const key = await publish(
          { name: 'publish', success: Schema.String, retry: { maxRetries: 1, delayMs: 1000 } },
          async ({ atomic }) => {
            if (++attempts === 1) throw new StudyError('transient', 'busy');

            return atomic(mark(`${label}-published`));
          }
        );

        times.push(now());

        return `${key}:${executionId}`;
      },
      triggers: []
    });

    const { value, rows } = await onMemoryEngine(
      await databases(),
      registration.layer,
      Effect.gen(function* () {
        const engine = yield* WorkflowEngine.WorkflowEngine;
        const options = { executionId: 'publish', payload: { label: 'context' } };

        // Returns once the first run suspends on its durable retry clock.
        const waited = yield* Effect.exit(
          engine.execute(published, { ...options, suspendedRetrySchedule: Schedule.recurs(0) })
        );
        const suspended = Exit.isFailure(waited) && attempts;

        yield* TestClock.adjust('1 second');

        return { suspended, result: yield* engine.execute(published, options) };
      })
    );

    expect(value).toStrictEqual({ suspended: 1, result: 'context-published:publish' });
    expect({ attempts, times }).toStrictEqual({ attempts: 2, times: [0, 1000, 1000] });
    expect(rows).toStrictEqual(['context-published', 'context-step']);
  }
);

test.server.stable(
  'guarded step work is fenced once the execution is cancelling',
  async ({ databases, expect }) => {
    let entered = 0;
    const fenced = labelled('test-context-fenced');
    const registration = defineWorkflowHandler(fenced, {
      uses: { database: Database },
      execute: async ({ step, database }, { label }, executionId) => {
        await step({ name: 'fenced' }, async ({ guarded }) => {
          workflowStore(database.store).requestCancellation(executionId, 'safe');
          await guarded(async ({ atomic }) => {
            entered++;
            atomic(mark(label));
          });
        });

        return label;
      },
      triggers: []
    });

    const { value, rows } = await onMemoryEngine(
      await databases(),
      registration.layer,
      Effect.exit(
        Effect.flatMap(WorkflowEngine.WorkflowEngine, (engine) =>
          engine.execute(fenced, { executionId: 'fenced', payload: { label: 'fenced' } })
        )
      )
    );

    expect(failureOf(value)).toMatchObject({ kind: 'cancelled' });
    expect({ entered, rows }).toStrictEqual({ entered: 0, rows: [] });
  }
);

test.server.stable(
  'settle runs its work with the failure kind and cleanup cancels before publishing',
  async ({ databases, expect }) => {
    const kinds: ErrorKind[] = [];
    const cancelled: string[] = [];
    const settled = labelled('test-context-settle');
    const cleaned = defineWorkflow({
      name: 'test-context-cleanup',
      version: 1,
      payload: Schema.Struct({ label: Schema.String, fail: Schema.Boolean }),
      success: Schema.String,
      error: failureSchema,
      idempotencyKey: ({ label }) => label
    });
    const settling = defineWorkflowHandler(settled, {
      uses: {},
      execute: async ({ step, settle }, { label }) => {
        try {
          return await step({ name: 'missing', success: Schema.String }, async () => {
            throw new StudyError('not_enough', 'missing');
          });
        } catch (error) {
          return settle(error, 'settled', async ({ atomic }, kind) => {
            kinds.push(kind);
            atomic(mark(`${label}-${kind}`));

            throw new StudyError('internal', 'settlement failed');
          });
        }
      },
      triggers: []
    });
    const cleaning = defineWorkflowHandler(cleaned, {
      uses: {},
      execute: ({ cleanup }, { label, fail }) =>
        cleanup({
          name: 'cleanup',
          success: Schema.String,
          executions: async () => [`${label}-child`],
          publish: async ({ atomic }) => {
            if (fail) throw new StudyError('unsupported', 'refused');

            return atomic(mark(`${label}-cleaned`));
          },
          settle: async ({ atomic }, kind) => {
            kinds.push(kind);
            atomic(mark(`${label}-${kind}`));
          },
          failureMessage: 'cleanup failed'
        }),
      triggers: []
    });

    const { value, rows } = await onMemoryEngine(
      await databases(),
      Layer.mergeAll(settling.layer, cleaning.layer),
      Effect.gen(function* () {
        const engine = yield* WorkflowEngine.WorkflowEngine;
        const run = <A>(effect: Effect.Effect<A, unknown>) =>
          Effect.map(Effect.exit(effect), failureOf);

        return {
          settled: yield* run(
            engine.execute(settled, { executionId: 'settle', payload: { label: 'settle' } })
          ),
          cleaned: yield* engine.execute(cleaned, {
            executionId: 'kept',
            payload: { label: 'kept', fail: false }
          }),
          failed: yield* run(
            engine.execute(cleaned, {
              executionId: 'failed',
              payload: { label: 'failed', fail: true }
            })
          )
        };
      }),
      { cancel: ({ id }) => Effect.sync(() => void cancelled.push(id)) }
    );

    expect(value).toMatchObject({
      settled: { kind: 'not_enough', message: 'settled' },
      cleaned: 'kept-cleaned',
      failed: { kind: 'unsupported', message: 'cleanup failed' }
    });
    expect({ kinds, cancelled }).toStrictEqual({
      kinds: ['not_enough', 'unsupported'],
      cancelled: ['kept-child', 'failed-child']
    });
    expect(rows).toStrictEqual(['failed-unsupported', 'kept-cleaned', 'settle-not_enough']);
  }
);

const decision = DurableDeferred.make('test-context-decision', {
  success: Schema.String,
  error: failureSchema
});

test.server.stable(
  'deferred await resumes with the value or failure another workflow completes',
  async ({ databases, expect }) => {
    const waiter = labelled('test-context-waiter');
    const releaser = defineWorkflow({
      name: 'test-context-releaser',
      version: 1,
      payload: Schema.Struct({ target: Schema.String, approve: Schema.Boolean }),
      success: Schema.String,
      error: failureSchema,
      idempotencyKey: ({ target }) => `release-${target}`
    });
    const waiting = defineWorkflowHandler(waiter, {
      uses: {},
      execute: async ({ deferred }, { label }) => `${label}:${await deferred.await(decision)}`,
      triggers: []
    });
    const releasing = defineWorkflowHandler(releaser, {
      uses: {},
      execute: async ({ deferred }, { target, approve }) => {
        const token = DurableDeferred.tokenFromExecutionId(decision, {
          workflow: waiter,
          executionId: target
        });

        await (approve
          ? deferred.succeed(decision, { token, value: 'approved' })
          : deferred.fail(decision, {
              token,
              error: { kind: 'not_enough', message: 'denied', retryAfterMs: null }
            }));

        return target;
      },
      triggers: []
    });

    const { value } = await onMemoryEngine(
      await databases(),
      Layer.mergeAll(waiting.layer, releasing.layer),
      Effect.gen(function* () {
        const engine = yield* WorkflowEngine.WorkflowEngine;
        const wait = (label: string) =>
          Effect.exit(
            engine.execute(waiter, {
              executionId: label,
              payload: { label },
              suspendedRetrySchedule: Schedule.recurs(0)
            })
          );
        const release = (target: string, approve: boolean) =>
          engine.execute(releaser, {
            executionId: `release-${target}`,
            payload: { target, approve }
          });

        yield* wait('yes');
        yield* wait('no');
        const pending = yield* engine.poll(waiter, 'yes');

        yield* release('yes', true);
        yield* release('no', false);

        return {
          pending,
          approved: yield* engine.execute(waiter, {
            executionId: 'yes',
            payload: { label: 'yes' }
          }),
          denied: failureOf(
            yield* Effect.exit(
              engine.execute(waiter, { executionId: 'no', payload: { label: 'no' } })
            )
          )
        };
      })
    );

    expect(value).toMatchObject({
      pending: { _tag: 'Some', value: { _tag: 'Suspended' } },
      approved: 'yes:approved',
      denied: { kind: 'not_enough', message: 'denied' }
    });
  }
);

test.server.stable(
  'workflow execution awaits the caller engine, falls back to its control and is otherwise unsupported',
  async ({ databases, expect }) => {
    const target = labelled('test-execution-target');
    const handler = defineWorkflowHandler(target, {
      uses: {},
      execute: async (_context, { label }) => {
        if (label === 'denied') throw new StudyError('not_enough', 'denied');

        return `ran:${label}`;
      },
      triggers: []
    });
    const start = asyncOperation(
      { workflows: workflowExecution },
      async ({ workflows }, label: string) =>
        workflows.execute(target, { executionId: label, payload: { label } })
    );
    const outcome = (label: string) =>
      Effect.map(Effect.result(start(label)), (result) =>
        Result.isSuccess(result)
          ? result.success
          : `${result.failure instanceof StudyError}:${result.failure.kind}`
      );
    const withoutEngine = <A, E>(effect: Effect.Effect<A, E>) =>
      Effect.updateContext(effect, (context: Context.Context<never>) =>
        Context.omit(WorkflowEngine.WorkflowEngine)(context)
      );

    const { value } = await onMemoryEngine(
      await databases(),
      handler.layer,
      Effect.gen(function* () {
        const engine = yield* WorkflowEngine.WorkflowEngine;
        const delegated = { run: Effect.provideService(WorkflowEngine.WorkflowEngine, engine) };

        return [
          yield* outcome('engine'),
          yield* outcome('denied'),
          yield* outcome('control').pipe(
            withoutEngine,
            Effect.provideService(WorkflowControl, { cancel: () => Effect.void, ...delegated })
          ),
          yield* outcome('unavailable').pipe(withoutEngine)
        ];
      })
    );

    expect(value).toEqual(['ran:engine', 'true:not_enough', 'ran:control', 'true:unsupported']);
  }
);
