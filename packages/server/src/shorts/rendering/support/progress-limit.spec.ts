import { expect, it } from 'vite-plus/test';

import { whileProgressing } from './progress-limit.ts';

const LIMIT_MS = 500;

const stalled = () => new Error('stalled');

const running = () => new AbortController().signal;

it('leaves work alone that takes longer than the limit while it progresses', async () => {
  const work = async (_signal: AbortSignal, progressed: () => void) => {
    const started = performance.now();

    while (performance.now() - started < LIMIT_MS * 2) {
      await Bun.sleep(1);
      progressed();
    }

    return 'finished';
  };

  expect(await whileProgressing(LIMIT_MS, running(), work, stalled)).toBe('finished');
});

it('stops work that no longer progresses, even when it never answers', async () => {
  const given = Promise.withResolvers<AbortSignal>();
  const work = async (signal: AbortSignal, progressed: () => void) => {
    progressed();
    given.resolve(signal);

    return Promise.withResolvers<never>().promise;
  };

  await expect(whileProgressing(1, running(), work, stalled)).rejects.toThrow('stalled');
  expect((await given.promise).aborted).toBe(true);
});

it('passes a cancellation on and leaves its failure as it is', async () => {
  const cancellation = new AbortController();
  const work = async (signal: AbortSignal) =>
    new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    });
  const waiting = whileProgressing(60_000, cancellation.signal, work, stalled);

  cancellation.abort();

  await expect(waiting).rejects.toThrow('cancelled');
});
