import { expect, test } from 'vite-plus/test';

import { TestClock } from '../../../../test/testing/test-clock.ts';
import { AgentToolSequence } from './agent-tool-sequence.ts';

test('records a failed execution and prevents later calls from running', async () => {
  const clock = new TestClock(10);
  const tools = new AgentToolSequence(clock);
  const signal = new AbortController().signal;
  const cause = new Error('Tool storage failure');
  let ran = false;
  const failed = tools.run(
    'one',
    async () => {
      clock.set(40);

      throw cause;
    },
    signal
  );
  const skipped = tools.run(
    'two',
    async () => {
      ran = true;
    },
    signal
  );

  await expect(failed).rejects.toMatchObject({ kind: 'internal', cause });
  await expect(skipped).rejects.toBe(tools.failure);
  expect(tools.read('one')).toEqual({
    startedAtMs: 10n,
    finishedAtMs: 40n,
    failure: tools.failure
  });
  expect(tools.read('two')).toBeUndefined();
  expect(ran).toBe(false);
});
