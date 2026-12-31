import { expect, test } from 'vite-plus/test';

import { ScriptCheck } from './script-check.ts';
import { MOST_ROUNDS, writeUntilGood } from './script-repair.ts';
import type { ScriptAnswer } from './script-repair.ts';
import type { EarlierVersion } from './short-writing.ts';

const scene = (claim: string) => ({ scene: 'bold_claim', say: 'Listen.', claim });

const good = scene('Venus turns west');

const broken = scene('Venus '.repeat(30));

const answer = (...scenes: unknown[]): ScriptAnswer => ({ written: { title: 'Venus', scenes } });

const unusable: ScriptAnswer = { unusable: { reason: 'It is not JSON.', answer: 'Sure! Here' } };

/** Runs the loop with a writer that sends these answers, and its last one from then on. */
async function writtenBy(...answers: ScriptAnswer[]) {
  const told: (EarlierVersion | undefined)[] = [];
  const result = await writeUntilGood(
    new ScriptCheck([], 'english', 12),
    async (round, earlier) => {
      told.push(earlier);

      return { ok: true, value: answers[Math.min(round, answers.length) - 1]! };
    }
  );

  return { result, told, rounds: told.length };
}

test('a script goes back whole, with its problems and good scenes, until it is right', async () => {
  const { result, told } = await writtenBy(
    answer(broken, good, scene('')),
    answer(good, good, scene('')),
    answer(good, good, good)
  );

  expect(result).toMatchObject({ ok: true, value: { title: 'Venus', scenes: [good, good, good] } });
  expect(told).toHaveLength(3);
  expect(told[0]).toBeUndefined();
  expect(told[1]).toMatchObject({
    title: 'Venus',
    scenes: [broken, good, { scene: 'bold_claim', say: 'Listen.' }],
    problems: [
      expect.stringMatching(/Scene 1: bold_claim claim/),
      expect.stringMatching(/Scene 3: bold_claim claim/)
    ],
    goodScenes: [2]
  });
  expect(told[2]).toMatchObject({ goodScenes: [1, 2] });
});

test('a scene that was good before and is broken now is asked back as it was', async () => {
  const { told } = await writtenBy(answer(good, broken), answer(broken, good), answer(good, good));

  expect(told[2]!.problems.at(-1)).toBe(
    `Scene 1: it was good before and you broke it. Put this back: ${JSON.stringify(good)}`
  );
});

test('with other scenes, a number is not taken for the scene it was before', async () => {
  const { told } = await writtenBy(answer(good, broken), answer(broken), answer(good));

  expect(told[2]!.problems.join()).not.toContain('good before');
});

test('an answer that is not a script is sent back like any other mistake', async () => {
  const { result, told } = await writtenBy(unusable, answer(good));

  expect(result.ok).toBe(true);
  expect(told[1]).toMatchObject({
    problems: [expect.stringContaining('It is not JSON.')],
    answer: 'Sure! Here'
  });
});

test('the script to correct is not forgotten when the answer to it cannot be read', async () => {
  const { told } = await writtenBy(answer(good, broken), unusable, answer(good, good));

  expect(told[2]).toMatchObject({ scenes: [good, broken], goodScenes: [1] });
  expect(told[2]!.problems).toHaveLength(2);
});

test('a writer that repeats itself is told so', async () => {
  const { told } = await writtenBy(answer(broken), answer(broken), answer(good));

  expect(told[1]!.instruction).not.toContain('same answer again');
  expect(told[2]!.instruction).toContain('same answer again');
});

test('when it never comes right, the best version goes on without its broken scenes', async () => {
  const last = scene('The end');
  const { result, rounds } = await writtenBy(
    answer(broken, good, good, last),
    answer(broken, broken, good, good, good)
  );

  expect(rounds).toBe(MOST_ROUNDS);
  expect(result).toMatchObject({ ok: true, value: { scenes: [good, good, last] } });
});

test.each([
  ['too few good scenes', answer(good, good, broken)],
  ['a problem of the whole script', { written: { title: '', scenes: [good, good, good] } }],
  ['no scenes', answer()],
  ['nothing readable', unusable]
])('a script that ends with %s is given up after the last round', async (_name, hopeless) => {
  const { result, rounds } = await writtenBy(hopeless);

  expect(rounds).toBe(MOST_ROUNDS);
  expect(result).toMatchObject({ ok: false, kind: 'model_unavailable' });
});

test('a writer that cannot be reached is not asked again', async () => {
  const failure = { ok: false, kind: 'rate_limited', message: 'Later' } as const;
  let asked = 0;
  const result = await writeUntilGood(new ScriptCheck([], 'english'), async () => {
    asked += 1;

    return failure;
  });

  expect(result).toEqual(failure);
  expect(asked).toBe(1);
});
