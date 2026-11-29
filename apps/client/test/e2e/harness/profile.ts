import { Clock, Context, Effect } from 'effect';

/** Canonical wall time is shared by browser presentation and committed store timestamps. */
export const captureProfile = {
  wallTime: '2026-11-13T11:00:00.000Z',
  focus: 'blur-passive-notebook-entry'
} as const;

/** The canonical store clock, which fixtures can rewind while they record earlier activity. */
export function captureTimestamps() {
  const live = Context.get(Context.empty(), Clock.Clock);
  const wall = Date.parse(captureProfile.wallTime);
  let rewound = 0;
  const millis = () => wall - rewound;
  const nanos = () => BigInt(millis()) * 1_000_000n;
  const clock: Clock.Clock = {
    monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: live.monotonicTimeNanos,
    sleep: (duration) => live.sleep(duration),
    currentTimeMillisUnsafe: millis,
    currentTimeMillis: Effect.sync(millis),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos)
  };

  /** Commits the writes of `run` as if they happened `seconds` before the canonical wall time. */
  async function ago<A>(seconds: number, run: () => Promise<A>) {
    if (rewound !== 0) throw new Error('Timestamp rewinds cannot overlap');

    rewound = seconds * 1000;

    try {
      return await run();
    } finally {
      rewound = 0;
    }
  }

  return { clock, ago };
}
