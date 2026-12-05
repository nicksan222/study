/** Canonical wall time is shared by browser presentation and committed store timestamps. */
export const captureProfile = {
  wallTime: '2026-11-13T11:00:00.000Z',
  focus: 'blur-passive-notebook-entry'
} as const;

/** The canonical store clock, which fixtures can rewind while they record earlier activity. */
export function captureTimestamps(adjust: (millis: number) => void | Promise<void>) {
  let rewound = false;

  /** Commits the writes of `run` as if they happened `seconds` before the canonical wall time. */
  async function ago<A>(seconds: number, run: () => Promise<A>) {
    if (rewound) throw new Error('Timestamp rewinds cannot overlap');

    rewound = true;

    try {
      await adjust(-seconds * 1000);

      try {
        return await run();
      } finally {
        await adjust(seconds * 1000);
      }
    } finally {
      rewound = false;
    }
  }

  return { ago };
}
