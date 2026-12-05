import { TestClock } from '@study/server/testing';

/** Canonical wall time is shared by browser presentation and committed store timestamps. */
export const captureProfile = {
  wallTime: '2026-11-13T11:00:00.000Z',
  focus: 'blur-passive-notebook-entry'
} as const;

/** The canonical store clock, which fixtures can rewind while they record earlier activity. */
export function captureTimestamps() {
  const clock = new TestClock(Date.parse(captureProfile.wallTime));
  let rewound = false;

  /** Commits the writes of `run` as if they happened `seconds` before the canonical wall time. */
  async function ago<A>(seconds: number, run: () => Promise<A>) {
    if (rewound) throw new Error('Timestamp rewinds cannot overlap');

    rewound = true;
    clock.adjust(-seconds * 1000);

    try {
      return await run();
    } finally {
      clock.adjust(seconds * 1000);
      rewound = false;
    }
  }

  return { clock, ago };
}
