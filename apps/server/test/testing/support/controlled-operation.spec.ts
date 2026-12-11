import { expect, test } from 'vite-plus/test';

import { createControlledOperation } from './controlled-operation.ts';

test('does not perform if cancellation arrives after the gate check', async () => {
  const controller = new AbortController();
  const reason = new Error('cancelled just before execution');
  let performed = false;
  const operation = createControlledOperation(() => {
    performed = true;
  });

  Object.defineProperty(controller.signal, 'throwIfAborted', {
    value: () => {
      AbortSignal.prototype.throwIfAborted.call(controller.signal);
      queueMicrotask(() => controller.abort(reason));
    }
  });

  await expect(operation.run(undefined, controller.signal)).rejects.toBe(reason);
  await operation.aborted;
  expect(performed).toBe(false);
});

test('reports the abort even if the settled callback throws', async () => {
  const controller = new AbortController();
  const cleanupError = new Error('cleanup failed');
  const operation = createControlledOperation(() => {}, {
    hold: true,
    onSettled: () => {
      throw cleanupError;
    }
  });
  let observedAbort = false;

  void operation.aborted.then(() => {
    observedAbort = true;
  });
  const outcome = operation.run(undefined, controller.signal);

  controller.abort();
  await expect(outcome).rejects.toBe(cleanupError);
  expect(observedAbort).toBe(true);
});

test('controlled operations expose invocation before releasing the real asynchronous boundary', async () => {
  const performed: string[] = [];
  const operation = createControlledOperation(
    (input: string) => {
      performed.push(input);

      return input.length;
    },
    { hold: true }
  );
  const result = operation.run('spoken');

  expect(await operation.called).toBe('spoken');
  expect(performed).toEqual([]);
  operation.release();
  expect(await result).toBe(6);
  expect(performed).toEqual(['spoken']);
});

test('controlled operations propagate cancellation and never perform an aborted outcome', async () => {
  const performed: string[] = [];

  for (const alreadyAborted of [false, true]) {
    const controller = new AbortController();
    const reason = new Error('cancelled boundary');
    const operation = createControlledOperation(
      (input: string) => {
        performed.push(input);
      },
      { hold: true }
    );

    if (alreadyAborted) controller.abort(reason);

    const outcome = operation.run('discarded', controller.signal).catch((error: unknown) => error);

    await operation.called;
    controller.abort(reason);
    await operation.aborted;
    operation.release();
    expect(await outcome).toBe(reason);
  }

  expect(performed).toEqual([]);
});

test('unheld operations preserve their asynchronous outcome and error identity', async () => {
  const operation = createControlledOperation(async (input: number) => input + 1);

  expect(await operation.run(4)).toBe(5);
  const failure = new Error('inference unavailable');
  const failed = createControlledOperation(() => {
    throw failure;
  });

  await expect(failed.run(undefined)).rejects.toBe(failure);
});

test('settles only after asynchronous work completes', async () => {
  const started = Promise.withResolvers<void>();
  const completion = Promise.withResolvers<number>();
  let settled = 0;
  const operation = createControlledOperation(
    () => {
      started.resolve();

      return completion.promise;
    },
    { onSettled: () => settled++ }
  );
  const result = operation.run(undefined);

  await started.promise;
  expect(settled).toBe(0);
  completion.resolve(17);
  await expect(result).resolves.toBe(17);
  expect(settled).toBe(1);
});
