import { test } from 'vite-plus/test';

import { observeUntil, pollUntil } from './observe.ts';

const options = { attempts: 3, interval: 0, message: 'observation did not settle' };

test('observations return the matching value and close the subscription', async ({ expect }) => {
  let closed = false;

  async function* source() {
    try {
      yield 'pending';
      yield 'ready';
      yield 'later';
    } finally {
      closed = true;
    }
  }

  expect(await observeUntil(source(), (value) => value === 'ready')).toBe('ready');
  expect(closed).toBe(true);
});

test('observations propagate failures and reject exhausted sequences', async ({ expect }) => {
  const failure = new Error('unavailable');

  async function* failing(): AsyncGenerator<never> {
    yield* [];

    throw failure;
  }

  async function* empty(): AsyncGenerator<string> {}

  await expect(observeUntil(failing(), () => true)).rejects.toBe(failure);
  await expect(observeUntil(empty(), () => true)).rejects.toThrow(
    'Observation ended before matching'
  );
});

test('polling stops on the first ready observation and returns it', async ({ expect }) => {
  for (const target of [1, 3]) {
    let reads = 0;
    const result = await pollUntil(
      async () => ++reads,
      (value) => value === target,
      options
    );

    expect(result).toBe(target);
    expect(reads).toBe(target);
  }
});

test('polling exhausts its exact observation budget', async ({ expect }) => {
  let reads = 0;
  let last = 0;

  await expect(
    pollUntil(
      async () => ++reads,
      (value) => {
        last = value;

        return false;
      },
      options
    )
  ).rejects.toThrow(options.message);
  expect(reads).toBe(3);
  expect(last).toBe(3);
});

test('polling propagates read failures without retrying them', async ({ expect }) => {
  let reads = 0;
  const failure = new Error('read failed');

  await expect(
    pollUntil(
      async () => {
        reads++;

        throw failure;
      },
      () => false,
      options
    )
  ).rejects.toBe(failure);
  expect(reads).toBe(1);
});

test('aborting polling stops further observations', async ({ expect }) => {
  const controller = new AbortController();
  let reads = 0;
  const { promise: observed, resolve } = Promise.withResolvers<void>();
  const polling = pollUntil(
    async () => {
      reads++;
      resolve();

      return false;
    },
    (value) => value,
    { ...options, interval: 3_600_000, signal: controller.signal }
  );

  await observed;
  controller.abort(new Error('stopped'));
  await expect(polling).rejects.toThrow('stopped');
  expect(reads).toBe(1);
});
