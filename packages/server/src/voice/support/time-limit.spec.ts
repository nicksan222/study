import { expect, it } from 'vite-plus/test';

import { withinTime } from './time-limit.ts';

/** Work that never ends by itself, only when it is stopped. */
const endless = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('stopped')), { once: true });
  });

const expired = () => new Error('too slow');

it('stops work that takes too long and says so', async () => {
  await expect(withinTime(1, AbortSignal.any([]), endless, expired)).rejects.toThrow('too slow');
});

it('leaves a cancellation and a failure of the work as they are', async () => {
  const cancellation = new AbortController();
  const waiting = withinTime(60_000, cancellation.signal, endless, expired);

  cancellation.abort();

  await expect(waiting).rejects.toThrow('stopped');
});
