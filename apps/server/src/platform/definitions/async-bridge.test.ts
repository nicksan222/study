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
import { normalizeError } from '#server/platform/errors/classify-error';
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

function runService<A, E>(effect: Effect.Effect<A, E, Database>) {
  return Effect.runPromiseExit(
    effect.pipe(Effect.provideService(Database, fakeDatabase), Effect.provideService(Caller, 'ada'))
  );
}

test.unit.stable(
  'async operations run dependencies with the calling fiber context and pass plain members through',
  async ({ expect }) => {
    const Service = defineService('test/AsyncContext', { probe: Probe }, (waiting) => ({
      read: waiting(async ({ probe }, suffix: string) => {
        const caller = await probe.caller();

        return `${probe.label}:${caller}:${probe.plain(1)}${suffix}`;
      })
    }));
    const exit = await runService(
      Effect.flatMap(Service, (service) => service.read('!')).pipe(
        Effect.provide(
          Service.layer.pipe(
            Layer.provide(probe),
            Layer.provide(Layer.succeed(Database, fakeDatabase))
          )
        )
      )
    );

    expect(exit).toStrictEqual(Exit.succeed('probe:ada:2!'));
  }
);

test.unit.stable(
  'awaited failures reject with the same StudyError and thrown values are normalized',
  async ({ expect }) => {
    const failure = new StudyError('not_found', 'missing');
    const thrown = new Error('private detail');
    let caught: unknown;
    const Service = defineService('test/AsyncFailures', { probe: Probe }, (waiting) => ({
      rethrow: waiting(async ({ probe }) => {
        try {
          return await probe.fail(failure);
        } catch (error) {
          caught = error;

          throw error;
        }
      }),
      throws: waiting(async () => {
        throw thrown;
      })
    }));
    const run = <A>(operation: (service: typeof Service.Service) => Effect.Effect<A, StudyError>) =>
      runService(
        Effect.flatMap(Service, operation).pipe(
          Effect.flip,
          Effect.provide(
            Service.layer.pipe(
              Layer.provide(probe),
              Layer.provide(Layer.succeed(Database, fakeDatabase))
            )
          )
        )
      );

    const rejected = await run((service) => service.rethrow());

    expect(caught).toBe(failure);
    expect(rejected).toStrictEqual(Exit.succeed(failure));

    const normalized = await run((service) => service.throws());
    const expected = normalizeError(thrown);

    expect(Exit.isSuccess(normalized) && normalized.value).toMatchObject({
      kind: expected.kind,
      message: expected.message
    });
    expect(Exit.isSuccess(normalized) && normalized.value.cause).toBe(thrown);
  }
);

test.unit.stable(
  'rethrowing a decoded awaited failure keeps it while defects stay unexpected',
  async ({ expect }) => {
    const decoded = { kind: 'not_enough' as const, message: 'too large', retryAfterMs: null };
    const defect = new Error('broken');
    const seen: boolean[] = [];
    const exit = await Effect.runPromiseExit(
      runAsync(async (invocation) => {
        try {
          await invocation.run(Effect.die(defect));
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

    expect(seen).toStrictEqual([false, true]);
    expect(exit).toStrictEqual(Exit.fail(decoded));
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
    const Service = CleanupService;
    const exit = await runService(
      Effect.gen(function* () {
        const entered = yield* Deferred.make<void>();
        const service = yield* Service;
        const fiber = yield* service
          .commit(order, () => Deferred.doneUnsafe(entered, Exit.void))
          .pipe(Effect.forkChild);

        yield* Deferred.await(entered);
        yield* Fiber.interrupt(fiber);

        return yield* Fiber.await(fiber);
      }).pipe(
        Effect.provide(
          Service.layer.pipe(
            Layer.provide(probe),
            Layer.provide(Layer.succeed(Database, fakeDatabase))
          )
        )
      )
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
    const Service = AtomicService;
    const save = (key: string, fail: boolean) =>
      Effect.runPromiseExit(
        Effect.flatMap(Service, (service) => service.save(key, fail)).pipe(
          Effect.provide(Service.layer),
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
