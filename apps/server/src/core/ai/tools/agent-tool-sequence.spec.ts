import { expect, test } from 'vite-plus/test';

import type { Clock } from '../../clock/clock.service.ts';
import { AgentToolSequence } from './agent-tool-sequence.ts';

test('records a failed execution and prevents later calls from running', async () => {
  let time = 10;
  const clock: Clock = { now: () => time, unixSeconds: () => 0n };
  const tools = new AgentToolSequence(clock);
  const signal = new AbortController().signal;
  const cause = new Error('Tool storage failure');
  let ran = false;
  const failed = tools.run(
    'one',
    async () => {
      time = 40;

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
