import { test } from '@study/testing';
import { Clock, Effect, Fiber } from 'effect';

import { captureProfile, captureTimestampClock } from './profile.ts';

test.unit.stable(
  'canonical wall time keeps real monotonic time, sleeps and cancellation',
  async ({ expect }) => {
    const clock = captureTimestampClock();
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
  }
);

test.unit.stable(
  'backdated writes read an earlier wall time only while they run',
  async ({ expect }) => {
    const clock = captureTimestampClock();
    const wall = Date.parse(captureProfile.wallTime);

    expect(await clock.backdate(7_200_000, async () => clock.currentTimeMillisUnsafe())).toBe(
      wall - 7_200_000
    );
    expect(clock.currentTimeMillisUnsafe()).toBe(wall);
    await expect(clock.backdate(1, () => clock.backdate(2, async () => {}))).rejects.toThrow(
      'nest'
    );
    expect(clock.currentTimeMillisUnsafe()).toBe(wall);
  }
);
