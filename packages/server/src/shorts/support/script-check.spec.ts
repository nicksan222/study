import { expect, test } from 'vite-plus/test';

import { problemLines } from './problem-text.ts';
import { neededChanges, ScriptCheck } from './script-check.ts';

const good = { scene: 'bold_claim', say: 'Listen.', claim: 'Venus turns west' };

const check = (scenes: unknown[], title = 'Venus', pictures: number[] = []) =>
  new ScriptCheck(pictures, 'english', 12).script({ title, scenes });

const problemsOf = (...input: Parameters<typeof check>) => problemLines(check(...input).problems);

test('every problem of a script is told at once, with what was written and what would be right', () => {
  const claim = 'Venus '.repeat(15).trim();
  const checked = check(
    [
      { ...good, claim },
      good,
      { scene: 'explosion' },
      {
        scene: 'table',
        say: 'Compare.',
        title: 'Moons',
        columns: ['Planet', 'Moons'],
        rows: [{ cells: ['Mars', '2'] }, { cells: ['Jupiter'] }]
      }
    ],
    'Venus '.repeat(30)
  );
  const lines = problemLines(checked.problems);

  expect(lines[0]).toMatch(
    /^title: you wrote "Venus .*which is 179 characters long. Use at most 80/
  );
  expect(lines[1]).toBe(
    `Scene 1: bold_claim claim: you wrote "${claim}", which is 89 characters long. Use at most 60 characters.`
  );
  expect(lines[2]).toMatch(/^Scene 3: "explosion" is not a scene\. Choose one of: .*bold_claim/);
  expect(lines[3]).toMatch(/^Scene 4: table rows 2 cells: it has 1 entries\. Use at least 2/);
  expect(checked.goodScenes).toEqual([2]);
  expect(checked.script).toBeUndefined();
});

test.each([
  ['a missing field', { scene: 'bold_claim', say: 'Listen.' }, /claim: it is missing/],
  ['a field of another kind', { ...good, claim: 4 }, /claim: you wrote 4\. It has to be a text/],
  ['a scene without a name', { say: 'Listen.' }, /"" is not a scene/],
  ['something else than a scene', 'Venus', /"" is not a scene/],
  [
    'a line that takes too long to say',
    { ...good, say: 'word '.repeat(60) },
    /say: .* at most 240/
  ],
  [
    'percentages that do not make a whole',
    {
      scene: 'shares',
      say: 'Look.',
      title: 'Air',
      shares: [
        { name: 'Nitrogen', percent: 78 },
        { name: 'Oxygen', percent: 41 }
      ]
    },
    /shares: you wrote .*78.*41.*add up to 100/
  ]
])('%s is explained', (_name, scene, problem) => {
  expect(problemsOf([scene])).toMatchObject([expect.stringMatching(problem)]);
});

test('a script without scenes, or with far too many, is told how many to use', () => {
  expect(problemsOf([])).toMatchObject([expect.stringMatching(/no scenes.*4 to 8/)]);
  expect(problemsOf(Array.from({ length: 13 }, () => good))).toMatchObject([
    expect.stringMatching(/13 scenes.*never more than 12/)
  ]);
});

test('a scene may only show the pictures there are', () => {
  const scene = { scene: 'full_picture', say: 'Look.', picture: 3, title: 'Clouds' };

  expect(problemsOf([scene], 'Clouds', [1, 2])).toEqual([
    'Scene 1: full_picture: there is no picture 3; this short has 1, 2.'
  ]);
  expect(problemsOf([scene])[0]).toContain('there are no pictures');
});

test('slips are mended before the script is judged', () => {
  const { script, problems } = check([{ ...good, scene: 'Bold Claim', claim: ' Venus  turns ' }]);

  expect(problems).toEqual([]);
  expect(script?.scenes).toEqual([{ ...good, claim: 'Venus turns' }]);
});

test('whoever wrote the script is told what to change and what to keep', () => {
  expect(neededChanges(check([good, { scene: 'explosion' }, good]))).toMatch(
    /^The script needs changes:\nScene 2: .*\nKeep these scenes exactly as they are: 1, 3\.\nSend the whole script again\.$/
  );
});
