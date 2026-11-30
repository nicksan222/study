import { test } from '@study/testing';
import { Clock, Effect, Fiber } from 'effect';

import { captureProfile, captureTimestamps } from './profile.ts';

test.unit.stable(
  'canonical wall time keeps real monotonic time, sleeps and cancellation',
  async ({ expect }) => {
    const { clock, ago } = captureTimestamps();
    const before = clock.monotonicTimeNanosUnsafe();
    const hostBefore = Date.now();

    await Effect.runPromise(
      Effect.sleep('20 millis').pipe(Effect.provideService(Clock.Clock, clock))
    );
    expect(clock.currentTimeMillisUnsafe()).toBe(Date.parse(captureProfile.wallTime));
    expect(await Effect.runPromise(clock.currentTimeMillis)).toBe(
      Date.parse(captureProfile.wallTime)
    );
    expect(await Effect.runPromise(clock.currentTimeNanos)).toBe(clock.currentTimeNanosUnsafe());
    expect(clock.monotonicTimeNanosUnsafe()).toBeGreaterThan(before);
    expect(Date.now()).toBeGreaterThan(hostBefore);
    await Effect.runPromise(
      Effect.gen(function* () {
        const sleeping = yield* Effect.forkChild(Effect.sleep('1 hour'));

        yield* Fiber.interrupt(sleeping);
      }).pipe(Effect.provideService(Clock.Clock, clock))
    );
    expect(await ago(60, () => Effect.runPromise(clock.currentTimeMillis))).toBe(
      Date.parse(captureProfile.wallTime) - 60_000
    );
    expect(clock.currentTimeMillisUnsafe()).toBe(Date.parse(captureProfile.wallTime));
    await expect(ago(60, () => ago(30, () => Promise.resolve()))).rejects.toThrow();
    expect(clock.currentTimeMillisUnsafe()).toBe(Date.parse(captureProfile.wallTime));
  }
);
