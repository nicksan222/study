/** @file Verifies that async feature bodies keep Effect context, failures, interruption and durable replay. */

import { failureSchema, StudyError } from '@study/contracts';
import { sql } from '@study/db';
import { test } from '@study/testing';
import { Cause, Context, Deferred, Effect, Exit, Fiber, Layer, Schedule, Schema } from 'effect';
import { TestClock } from 'effect/testing';
import { DurableDeferred, WorkflowEngine } from 'effect/workflow';

import { ServerContext } from '#server/platform/database/context';
import { Database } from '#server/platform/database/database';
import { isFailure, runAsync } from '#server/platform/definitions/async-bridge';
import { defineService } from '#server/platform/definitions/define-service';
import { defineStore, storeMutation } from '#server/platform/definitions/define-store';
import { defineWorkflow } from '#server/platform/definitions/define-workflow';
import { defineWorkflowHandler } from '#server/platform/definitions/define-workflow-handler';
import { asStudyError, normalizeError } from '#server/platform/errors/classify-error';
import { WorkflowConfiguration } from '#server/platform/workflows/configuration';

const fakeDatabase = { store: {} as Database['Service']['store'] };

class Caller extends Context.Service<Caller, string>()('test/AsyncCaller') {}

class Probe extends Context.Service<
  Probe,
  {
    readonly label: string;
    readonly caller: () => Effect.Effect<string, never, Caller>;
    readonly fail: (error: StudyError) => Effect.Effect<never, StudyError>;
    readonly plain: (value: number) => number;
  }
>()('test/AsyncProbe') {}

const probe = Layer.succeed(Probe, {
  label: 'probe',
  caller: () => Caller,
  fail: (error) => Effect.fail(error),
  plain: (value) => value + 1
});

function untilInterrupted(started: Deferred.Deferred<void>, released: Deferred.Deferred<void>) {
  return Deferred.succeed(started, undefined).pipe(
    Effect.andThen(Effect.never),
    Effect.onInterrupt(() => Deferred.succeed(released, undefined))
  );
}

/** Build a service over the probe and run `use` against it as caller `ada`. */
function withService<I, S, E, A, X>(
  Service: Context.Key<I, S> & { readonly layer: Layer.Layer<I, E, Probe | Database> },
  use: (service: S) => Effect.Effect<A, X, Caller>
) {
  return Effect.runPromiseExit(
    Effect.gen(function* () {
      return yield* use(yield* Service);
    }).pipe(
      Effect.provide(Service.layer.pipe(Layer.provide(probe))),
      Effect.provideService(Database, fakeDatabase),
      Effect.provideService(Caller, 'ada')
    )
  );
}

test.unit.stable(
  'async operations run dependencies with the calling fiber context, pass plain members through and keep awaited failures',
  async ({ expect }) => {
    const failure = new StudyError('not_found', 'missing');
    let caught: unknown;
    const Service = defineService('test/AsyncContext', { probe: Probe }, (waiting) => ({
      read: waiting(async ({ probe }, suffix: string) => {
        const caller = await probe.caller();

        return `${probe.label}:${caller}:${probe.plain(1)}${suffix}`;
      }),
      rethrow: waiting(async ({ probe }) => {
        try {
          return await probe.fail(failure);
        } catch (error) {
          caught = error;

          throw error;
        }
      })
    }));

    expect(await withService(Service, (service) => service.read('!'))).toStrictEqual(
      Exit.succeed('probe:ada:2!')
    );
    expect(await withService(Service, (service) => Effect.flip(service.rethrow()))).toStrictEqual(
      Exit.succeed(failure)
    );
    expect(caught).toBe(failure);
  }
);

test.unit.stable(
  'decoded awaited failures and thrown values become StudyError while defects stay unexpected',
  async ({ expect }) => {
    const decoded = { kind: 'not_enough' as const, message: 'too large', retryAfterMs: null };
    const thrown = new Error('private detail');
    const seen: boolean[] = [];
    const exit = await Effect.runPromiseExit(
      runAsync(async (invocation) => {
        try {
          await invocation.run(Effect.die(new Error('broken')));
        } catch (error) {
          seen.push(isFailure(error));
        }

        try {
          await invocation.run(Effect.fail(decoded));
        } catch (error) {
          seen.push(isFailure(error));

          throw error;
        }
      })
    );
    const normalized = await Effect.runPromiseExit(
      runAsync(async () => {
        throw thrown;
      })
    );
    const expected = normalizeError(thrown);

    expect(seen).toStrictEqual([false, true]);
    expect(exit).toStrictEqual(Exit.fail(asStudyError(decoded)));
    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBeInstanceOf(StudyError);
    expect(normalized).toStrictEqual(Exit.fail(expected));
    expect(Exit.isFailure(normalized) && Cause.squash(normalized.cause)).toMatchObject({
      cause: thrown
    });
  }
);

test.unit.stable(
  'interrupting the caller aborts the signal and interrupts the awaited effect',
  async ({ expect }) => {
    const exit = await Effect.runPromise(
      Effect.gen(function* () {
        const started = yield* Deferred.make<void>();
        const released = yield* Deferred.make<void>();
        let signal: AbortSignal | undefined;
        let later = false;
        const mark = Effect.sync(() => {
          later = true;
        });
        const fiber = yield* runAsync(async (invocation) => {
          signal = invocation.signal;

          try {
            await invocation.run(untilInterrupted(started, released));
          } catch {
            await invocation.run(mark);
          }

          return 'swallowed';
        }).pipe(Effect.forkChild);

        yield* Deferred.await(started);
        yield* Fiber.interrupt(fiber);
        yield* Deferred.await(released);

        return { exit: yield* Fiber.await(fiber), aborted: signal?.aborted, later };
      })
    );

    expect(Exit.isFailure(exit.exit) && Cause.hasInterruptsOnly(exit.exit.cause)).toBe(true);
    expect(exit.aborted).toBe(true);
    expect(exit.later).toBe(false);
  }
);

test.unit.stable(
  'an interrupted await cannot be swallowed by try and catch and later calls never run',
  async ({ expect }) => {
    let later = 0;
    const exit = await Effect.runPromiseExit(
      runAsync(async (invocation) => {
        try {
          await invocation.run(Effect.interrupt);
        } catch {
          await invocation.run(Effect.sync(() => later++)).catch(() => undefined);
          invocation.run(Effect.sync(() => later++)).catch(() => undefined);
        }

        return 'recovered';
      })
    );

    expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    expect(later).toBe(0);
  }
);

const CleanupService = defineService('test/AsyncCleanup', { probe: Probe }, (waiting) => ({
  commit: waiting(async ({ defer, protect, signal }, order: string[], entered: () => void) => {
    defer(async ({ probe }) => {
      order.push(`cleanup:${probe.plain(1)}`);
    });

    return protect(async ({ probe }) => {
      const aborted = Promise.withResolvers<unknown>();

      signal.addEventListener('abort', aborted.resolve);
      order.push(`protected:${await probe.caller()}`);
      entered();
      await aborted.promise;
      order.push(`committed:${await probe.caller()}`);
    });
  })
}));

test.unit.stable(
  'protected work finishes and deferred cleanup runs when the caller is interrupted',
  async ({ expect }) => {
    const order: string[] = [];
    const enter = (entered: Deferred.Deferred<void>) => () =>
      Deferred.doneUnsafe(entered, Exit.void);
    const exit = await withService(CleanupService, (service) =>
      Effect.gen(function* () {
        const entered = yield* Deferred.make<void>();
        const fiber = yield* service.commit(order, enter(entered)).pipe(Effect.forkChild);

        yield* Deferred.await(entered);
        yield* Fiber.interrupt(fiber);

        return yield* Fiber.await(fiber);
      })
    );

    expect(
      Exit.isSuccess(exit) &&
        Exit.isFailure(exit.value) &&
        Cause.hasInterruptsOnly(exit.value.cause)
    ).toBe(true);
    expect(order).toStrictEqual(['protected:ada', 'committed:ada', 'cleanup:2']);
  }
);

test.unit.stable(
  'a failing deferred cleanup runs every finalizer and keeps the body outcome',
  async ({ expect }) => {
    const cleanupFailure = new StudyError('internal', 'cleanup');
    const bodyFailure = new StudyError('not_found', 'body');
    const outcome = (body: () => Promise<string>) => {
      const order: string[] = [];

      return Effect.runPromise(
        Effect.exit(
          runAsync(async (invocation) => {
            invocation.defer(Effect.sync(() => order.push('first')));
            invocation.defer(Effect.fail(cleanupFailure));
            invocation.defer(Effect.sync(() => order.push('last')));

            return body();
          })
        )
      ).then((exit) => ({ exit, order }));
    };

    const succeeded = await outcome(async () => 'value');
    const failed = await outcome(() => Promise.reject(bodyFailure));

    expect(succeeded).toStrictEqual({ exit: Exit.succeed('value'), order: ['last', 'first'] });
    expect(failed.order).toStrictEqual(['last', 'first']);
    expect(Exit.isFailure(failed.exit) && Cause.squash(failed.exit.cause)).toBe(bodyFailure);
  }
);

test.unit.stable('awaited sleeps follow the TestClock deterministically', async ({ expect }) => {
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const sleeping = yield* Deferred.make<void>();
      const fiber = yield* runAsync(async (invocation) => {
        await invocation.run(
          Deferred.succeed(sleeping, undefined).pipe(Effect.andThen(Effect.sleep('1 minute')))
        );

        return 'woke';
      }).pipe(Effect.forkChild);

      yield* Deferred.await(sleeping);
      yield* TestClock.adjust('59 seconds');
      const early = fiber.pollUnsafe();

      yield* TestClock.adjust('1 second');

      return { early, value: yield* Fiber.join(fiber) };
    }).pipe(Effect.provide(TestClock.layer()))
  );

  expect(result).toStrictEqual({ early: undefined, value: 'woke' });
});

const preferences = defineStore({
  name: 'test/AsyncPreferences',
  entity: { singular: 'preference', plural: 'preferences' },

  make: ({ db }) => ({
    queries: {},
    mutations: {
      insert: storeMutation({
        changes: ['settings'],
        input: Schema.String,
        output: Schema.String,
        run: (key) => {
          db.orm.run(
            sql`INSERT INTO preferences (scope, key, value) VALUES ('async', ${key}, 'null')`
          );

          return key;
        }
      })
    }
  })
});

const AtomicService = defineService('test/AsyncAtomic', {}, (waiting) => ({
  save: waiting(async ({ atomic }, key: string, fail: boolean) =>
    atomic((tx) => {
      const saved = tx.store(preferences).insert(key);

      if (fail) throw new StudyError('invalid_input', 'rejected');

      return saved;
    })
  )
}));

test.server.stable(
  'atomic commits or rolls back one synchronous transaction with the captured database',
  async ({ databases, expect }) => {
    const location = await databases();
    const store = new ServerContext(await location.open());
    const save = (key: string, fail: boolean) =>
      Effect.runPromiseExit(
        Effect.flatMap(AtomicService, (service) => service.save(key, fail)).pipe(
          Effect.provide(AtomicService.layer),
          Effect.provideService(Database, { store })
        )
      );

    try {
      expect(await save('kept', false)).toStrictEqual(Exit.succeed('kept'));
      const failed = await save('dropped', true);

      expect(Exit.isFailure(failed) && Cause.squash(failed.cause)).toMatchObject({
        kind: 'invalid_input',
        message: 'rejected'
      });
      expect(
        store.db.orm.all(sql`SELECT key FROM preferences WHERE scope = 'async' ORDER BY key`)
      ).toStrictEqual([{ key: 'kept' }]);
    } finally {
      store.close();
      await location.cleanup();
    }
  }
);

const gated = defineWorkflow({
  name: 'async-bridge-gate',
  version: 1,
  payload: Schema.Struct({ label: Schema.String }),
  success: Schema.String,
  error: failureSchema,
  idempotencyKey: ({ label }) => label
});

const gate = DurableDeferred.make('async-bridge-gate');

class Gate extends Context.Service<
  Gate,
  { readonly wait: () => Effect.Effect<void, never, WorkflowEngine.WorkflowInstance> }
>()('test/AsyncGate') {}

function recordExit(exits: { readonly interrupted: boolean; readonly suspended: boolean }[]) {
  return <A, E>(exit: Exit.Exit<A, E>) =>
    Effect.map(WorkflowEngine.WorkflowInstance, (instance) => {
      exits.push({
        interrupted: Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause),
        suspended: instance.suspended
      });
    });
}

test.unit.stable(
  'durable suspension inside an async handler suspends the engine and replay reuses recorded steps',
  async ({ expect }) => {
    let runs = 0;
    let steps = 0;
    let catches = 0;
    let compensations = 0;
    const exits: { readonly interrupted: boolean; readonly suspended: boolean }[] = [];
    const registration = defineWorkflowHandler(gated, {
      uses: { gate: Gate },
      execute: async ({ gate, step }, { label }) => {
        runs++;
        const first = await step({ name: 'first', success: Schema.String }, async () => {
          steps++;

          return `${label}-recorded`;
        });

        try {
          await gate.wait();
        } catch (error) {
          catches++;
          await step({ name: 'compensate' }, async () => {
            compensations++;
          });

          throw error;
        }

        return first;
      },
      triggers: []
    });

    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const engine = yield* WorkflowEngine.WorkflowEngine;
          const options = { executionId: 'one', payload: { label: 'one' } };

          yield* engine.register(gated, (payload, executionId) =>
            registration.handler(payload, executionId).pipe(Effect.onExit(recordExit(exits)))
          );
          yield* engine.execute(gated, { ...options, discard: true });
          const waited = yield* Effect.exit(
            engine.execute(gated, { ...options, suspendedRetrySchedule: Schedule.recurs(0) })
          );
          const polled = yield* engine.poll(gated, 'one');

          yield* DurableDeferred.succeed(gate, {
            token: DurableDeferred.tokenFromExecutionId(gate, {
              workflow: gated,
              executionId: 'one'
            }),
            value: undefined
          });

          return { waited, polled, value: yield* engine.execute(gated, options) };
        }).pipe(
          Effect.provide(WorkflowEngine.layerMemory),
          Effect.provideService(Gate, { wait: () => DurableDeferred.await(gate) }),
          Effect.provideService(Database, fakeDatabase),
          Effect.provideService(WorkflowConfiguration, { revision: Effect.succeed('fixed') })
        )
      )
    );

    expect(Exit.isFailure(result.waited) && Cause.hasDies(result.waited.cause)).toBe(true);
    expect(result.polled).toMatchObject({ _tag: 'Some', value: { _tag: 'Suspended' } });
    expect(result.value).toBe('one-recorded');
    expect(exits).toStrictEqual([
      { interrupted: true, suspended: true },
      { interrupted: false, suspended: false }
    ]);
    expect({ runs, steps, catches, compensations }).toStrictEqual({
      runs: 2,
      steps: 1,
      catches: 1,
      compensations: 0
    });
  }
);
