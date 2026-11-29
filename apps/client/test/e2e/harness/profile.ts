import { Clock, Context, Effect } from 'effect';

/** Canonical wall time is shared by browser presentation and committed store timestamps. */
export const captureProfile = {
  wallTime: '2026-11-13T11:00:00.000Z',
  focus: 'blur-passive-notebook-entry'
} as const;

/** Committed timestamps read the canonical wall time, shifted earlier while a seed backdates its writes. */
export function captureTimestampClock(): Clock.Clock & {
  backdate: <A>(millis: number, run: () => Promise<A>) => Promise<A>;
} {
  const live = Context.get(Context.empty(), Clock.Clock);
  const wall = Date.parse(captureProfile.wallTime);
  let earlier = 0;
  const millis = () => wall - earlier;
  const nanos = () => BigInt(millis()) * 1_000_000n;

  return {
    monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: live.monotonicTimeNanos,
    sleep: (duration) => live.sleep(duration),
    currentTimeMillisUnsafe: millis,
    currentTimeMillis: Effect.sync(millis),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos),
    backdate: async (shift, run) => {
      if (earlier !== 0) throw new Error('Backdated writes do not nest');

      earlier = shift;

      try {
        return await run();
      } finally {
        earlier = 0;
      }
    }
  };
}
