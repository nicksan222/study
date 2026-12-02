/** @file Verifies the AI concurrency gate’s capacity, interruption, release, and metric behavior. These tests cover both direct use and reuse through an Effect layer. */

import type { StudyError } from '@study/contracts';
import type { ConcurrencySettings } from '@study/contracts';
import { test } from '@study/testing';
import { Deferred, Effect, Exit, Fiber, Metric, Queue, Result, Scope, Stream } from 'effect';

import {
  AiAdmission,
  AiWorkload,
  admissionLayer,
  makeAdmission,
  withAdmissionSettings
} from '#server/platform/ai/admission';

/** Admits work through `run` that holds its permit until the returned `release` runs. */
const occupy = <E, R>(
  run: (work: Effect.Effect<void>) => Effect.Effect<void, E, R>,
  work: Effect.Effect<void> = Effect.void
) =>
  Effect.gen(function* () {
    const entered = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    const fiber = yield* Effect.forkChild(
      run(
        Deferred.succeed(entered, undefined).pipe(
          Effect.andThen(work),
          Effect.andThen(Deferred.await(release))
        )
      )
    );

    yield* Deferred.await(entered);

    return { fiber, release: Deferred.succeed(release, undefined) };
  });

const bulk = Effect.provideService(AiWorkload, 'bulk');

test.unit.stable(
  'limits active work, interrupts queued work without dispatch, and releases on failure',
  async ({ assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const snapshots = await Effect.runPromise(
      Effect.gen(function* () {
        const gate = makeAdmission({ concurrency: 2, maxWaiting: 1 });
        const release = yield* Deferred.make<void>();
        const started = yield* Deferred.make<void>();
        let active = 0;
        let dispatches = 0;
        const work = gate.run(
          Effect.gen(function* () {
            dispatches++;
            active++;

            if (active === 2) yield* Deferred.succeed(started, undefined);

            yield* Deferred.await(release);
          })
        );
        const first = yield* Effect.forkChild(work);
        const second = yield* Effect.forkChild(work);

        yield* Deferred.await(started);
        const waiting = yield* Effect.forkChild(work);

        yield* Effect.yieldNow;
        const overflow = yield* Effect.flip(gate.run(Effect.void));

        assert.ok(overflow.kind === 'rate_limited');
        yield* Fiber.interrupt(waiting);
        assert.strictEqual(dispatches, 2);
        yield* Deferred.succeed(release, undefined);
        yield* Fiber.join(first);
        yield* Fiber.join(second);
        yield* Effect.exit(gate.run(Effect.fail('failure')));
        assert.strictEqual(yield* gate.run(Effect.succeed('released')), 'released');

        return yield* Metric.snapshot;
      }).pipe(
        Effect.provideService(Metric.MetricRegistry, new Map()),
        Effect.provideService(Metric.CurrentMetricAttributes, { requestId: 'secret' })
      )
    );
    const admission = snapshots.find((value) => value.id === 'study.ai.admission');

    assert.ok(admission?.type === 'Counter');

    if (admission?.type === 'Counter') assert.strictEqual(admission.state.count, 4);

    const active = snapshots.find((value) => value.id === 'study.ai.active');

    assert.ok(active?.type === 'Gauge');

    if (active?.type === 'Gauge') assert.strictEqual(active.state.value, 0);

    expect(JSON.stringify(snapshots)).not.toMatch(/requestId|secret/);
  }
);

test.unit.stable('rejects invalid capacity at construction', ({ assert: assertions }) => {
  const assert: test.Assert = assertions;

  for (const concurrency of [0, 9, 1.5, Infinity, NaN]) {
    assert.throws(() => makeAdmission({ concurrency }));
  }
});

test.unit.stable(
  'holds a permit until a stream consumer ends and releases it on interruption',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    await Effect.runPromise(
      Effect.gen(function* () {
        const gate = makeAdmission({ concurrency: 1, maxWaiting: 1 });
        const done = yield* Deferred.make<void>();
        const stream = Stream.callback<number, StudyError>((queue) =>
          gate.run(
            Queue.offer(queue, 1).pipe(
              Effect.andThen(Effect.never),
              Effect.ensuring(Deferred.succeed(done, undefined))
            )
          )
        );

        yield* Stream.runDrain(Stream.take(stream, 1));
        yield* Deferred.await(done);
        assert.strictEqual(yield* gate.run(Effect.succeed('free')), 'free');
      })
    );
  }
);

test.unit.stable(
  'layer reuse shares the owner across independent consumers and releases on defect',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    await Effect.runPromise(
      Effect.gen(function* () {
        const owner = makeAdmission({ concurrency: 1, maxWaiting: 0 });
        const layer = admissionLayer(owner);
        const admitted = (work: Effect.Effect<void>) =>
          AiAdmission.pipe(
            Effect.flatMap((admission) => admission.run(work)),
            Effect.provide(layer)
          );
        const held = yield* occupy(admitted);
        const other = admitted(Effect.void);

        assert.ok((yield* Effect.flip(other)).kind === 'rate_limited');
        yield* held.release;
        yield* Fiber.join(held.fiber);
        yield* Effect.exit(owner.run(Effect.die('defect')));
        yield* other;
      })
    );
  }
);

test.unit.stable(
  'closing a scope interrupts active and waiting fibers',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    await Effect.runPromise(
      Effect.gen(function* () {
        const gate = makeAdmission({ concurrency: 1, maxWaiting: 1 });
        const scope = yield* Scope.make();
        const entered = yield* Deferred.make<void>();
        const stopped = yield* Deferred.make<void>();
        let dispatched = 0;
        const work = gate.run(
          Effect.gen(function* () {
            dispatched++;
            yield* Deferred.succeed(entered, undefined);
            yield* Effect.never;
          }).pipe(Effect.ensuring(Deferred.succeed(stopped, undefined)))
        );

        yield* Scope.provide(Effect.forkScoped(work), scope);
        yield* Deferred.await(entered);
        yield* Scope.provide(Effect.forkScoped(work), scope);
        yield* Effect.yieldNow;
        yield* Scope.close(scope, Exit.void);
        yield* Deferred.await(stopped);
        assert.strictEqual(dispatched, 1);
        yield* gate.run(Effect.void);
      })
    );
  }
);

test.unit.stable(
  'resizing starts queued work when raised and preserves active work when lowered',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    await Effect.runPromise(
      Effect.gen(function* () {
        const gate = makeAdmission({ concurrency: 1, maxWaiting: 2 });
        const releases = yield* Effect.all([
          Deferred.make<void>(),
          Deferred.make<void>(),
          Deferred.make<void>()
        ]);
        const entered = yield* Effect.all([
          Deferred.make<void>(),
          Deferred.make<void>(),
          Deferred.make<void>()
        ]);
        let dispatches = 0;
        const work = (index: number) =>
          gate.run(
            Effect.gen(function* () {
              dispatches++;
              yield* Deferred.succeed(entered[index]!, undefined);
              yield* Deferred.await(releases[index]!);
            })
          );
        const first = yield* Effect.forkChild(work(0));

        yield* Deferred.await(entered[0]!);
        const second = yield* Effect.forkChild(work(1));

        yield* Effect.yieldNow;
        assert.strictEqual(dispatches, 1);
        yield* gate.configure({ maxConcurrentAi: 2, maxQueuedAi: 1 });
        yield* Deferred.await(entered[1]!);
        const third = yield* Effect.forkChild(work(2));

        yield* Effect.yieldNow;
        yield* gate.configure({ maxConcurrentAi: 1, maxQueuedAi: 0 });
        assert.ok((yield* Effect.flip(gate.run(Effect.void))).kind === 'rate_limited');
        yield* Deferred.succeed(releases[0]!, undefined);
        yield* Fiber.join(first);
        yield* Effect.yieldNow;
        assert.strictEqual(dispatches, 2);
        yield* Deferred.succeed(releases[1]!, undefined);
        yield* Fiber.join(second);
        yield* Deferred.await(entered[2]!);
        assert.strictEqual(dispatches, 3);
        yield* Deferred.succeed(releases[2]!, undefined);
        yield* Fiber.join(third);
        assert.strictEqual(yield* gate.run(Effect.succeed('released')), 'released');
      })
    );
  }
);

test.unit.stable(
  'refreshes persisted limits before new work using the same admission owner',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    await Effect.runPromise(
      Effect.gen(function* () {
        const owner = makeAdmission();
        let settings: ConcurrencySettings = { maxConcurrentAi: 1, maxQueuedAi: 0 };
        const gate = withAdmissionSettings(
          owner,
          Effect.sync(() => settings)
        );
        const held = yield* occupy((work) => gate.run(work));

        assert.ok((yield* Effect.flip(gate.run(Effect.void))).kind === 'rate_limited');
        settings = { maxConcurrentAi: 2, maxQueuedAi: 0 };
        assert.strictEqual(yield* gate.run(Effect.succeed('new capacity')), 'new capacity');
        assert.ok(
          (yield* Effect.flip(owner.configure({ maxConcurrentAi: 0, maxQueuedAi: 0 }))).kind ===
            'invalid_input'
        );
        yield* held.release;
        yield* Fiber.join(held.fiber);
      })
    );
  }
);

test.unit.stable(
  'bulk saturation reserves admission for interactive work and releases interrupted capacity',
  async ({ assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    await Effect.runPromise(
      Effect.gen(function* () {
        const gate = makeAdmission({ concurrency: 1, maxWaiting: 1 });
        const held = yield* occupy((work) => gate.run(work).pipe(bulk));
        const rejected = yield* Effect.result(gate.run(Effect.void).pipe(bulk));

        assert.isTrue(Result.isFailure(rejected));

        if (Result.isFailure(rejected)) expect(rejected.failure.kind).toBe('rate_limited');

        const interactive = yield* Effect.forkChild(gate.run(Effect.succeed('interactive')));

        yield* Effect.yieldNow;
        yield* held.release;
        expect(yield* Fiber.join(interactive)).toBe('interactive');
        yield* Fiber.join(held.fiber);
        expect(yield* gate.run(Effect.succeed('released')).pipe(bulk)).toBe('released');
      })
    );
  }
);

test.unit.stable('interrupting admitted bulk work releases its capacity', async ({ expect }) => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const gate = makeAdmission({ concurrency: 1, maxWaiting: 0 });
      const held = yield* occupy((work) => gate.run(work).pipe(bulk), Effect.never);

      yield* Fiber.interrupt(held.fiber);
      expect(yield* gate.run(Effect.succeed('released')).pipe(bulk)).toBe('released');
    })
  );
});
