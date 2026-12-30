import { expect, test } from 'vite-plus/test';

import { mendScript } from './script-mending.ts';

const mended = (scene: unknown) => mendScript({ title: 'Venus', scenes: [scene] }).scenes[0];

test.each(['Bold claim', 'bold-claim', 'BOLD_CLAIM', 'boldClaim', ' bold_claim '])(
  'the scene name "%s" means the preset it nearly spells',
  (scene) => {
    expect(mended({ scene, claim: 'It spins' })).toEqual({
      scene: 'bold_claim',
      claim: 'It spins'
    });
  }
);

test('a scene that no preset is nearly called keeps its name', () => {
  expect(mended({ scene: 'bold_claims' })).toEqual({ scene: 'bold_claims' });
});

test('fields and entries that were left empty are left out', () => {
  const words = [{ word: 'valley', meaning: 'low land', example: null }];

  expect(
    mendScript({
      title: ' Mountains ',
      scenes: [
        { scene: 'vocabulary', title: '', words: [...words, { word: ' ', meaning: '' }] },
        { scene: '', say: '' },
        null
      ]
    })
  ).toEqual({
    title: 'Mountains',
    scenes: [{ scene: 'vocabulary', words: [{ word: 'valley', meaning: 'low land' }] }]
  });
});

test('an empty entry between others, and a number that is zero, are not left out', () => {
  const points = [
    { label: 'One', value: 2 },
    { label: '', value: 0 },
    { label: 'Two', value: 0 }
  ];

  expect(mended({ scene: 'line_chart', points })).toMatchObject({
    points: [points[0], { value: 0 }, points[2]]
  });
  expect(mended({ scene: 'other', points: [{ x: 1 }, { x: 0 }], values: [3, 0] })).toMatchObject({
    points: [{ x: 1 }, { x: 0 }],
    values: [3, 0]
  });
});

test('empty rows and cells at the end of a table are left out', () => {
  expect(
    mended({
      scene: 'table',
      columns: ['Planet', 'Moons', ''],
      rows: [{ cells: ['Mars', '2', ''] }, { cells: ['', '', ''], say: null }]
    })
  ).toEqual({
    scene: 'table',
    columns: ['Planet', 'Moons'],
    rows: [{ cells: ['Mars', '2'] }]
  });
});

test.each([
  ['parts of one become percentages', [0.25, 0.75], [25, 75]],
  ['percentages stay as they are', [40, 60], [40, 60]],
  ['parts that do not make a whole are left to the writer', [0.2, 0.3], [0.2, 0.3]],
  ['percentages that add up to more are left to the writer', [78, 41], [78, 41]]
])('%s', (_name, written, expected) => {
  const shares = (percents: readonly number[]) =>
    percents.map((percent) => ({ name: 'Part', percent }));

  expect(mended({ scene: 'shares', shares: shares(written) })).toMatchObject({
    shares: shares(expected)
  });
});

test.each([
  [2, 2],
  [3, undefined],
  [0, undefined],
  [1.5, undefined]
])('highlighting line %s of two highlights %s', (highlight, expected) => {
  const lines = ['if ready:  ', '\t\tgo()'];

  expect(mended({ scene: 'code', lines, highlight })).toEqual({
    scene: 'code',
    lines: ['if ready:', '    go()'],
    highlight: expected
  });
});

test('what cannot be read as a scene is left for the check to explain', () => {
  expect(mended('a scene about Venus')).toBe('a scene about Venus');
  expect(mended({ scene: 'code', lines: 'go()' })).toEqual({ scene: 'code', lines: 'go()' });
});
