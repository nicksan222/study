import { expect, test } from 'vite-plus/test';

import { MOST_PARTS, partsWithinLimit } from './short-parts.ts';

const script = (title: string, words: number) => ({
  title,
  scenes: [
    {
      scene: 'vocabulary' as const,
      say: 'Say each one out loud.',
      title,
      words: Array.from({ length: words }, (_, index) => ({
        word: `Word ${index + 1}`,
        meaning: `What word ${index + 1} means in the mountains`
      }))
    }
  ]
});

const partsOf = (...scripts: ReturnType<typeof script>[]) =>
  partsWithinLimit({
    requestId: 'request',
    style: 'bold',
    language: 'english',
    pictures: [],
    scripts
  }).map(({ title, part, parts }) => ({ title, part, parts }));

test('a request keeps as many whole scripts as may be drawn, and always its first', () => {
  const half = partsOf(script('One', 100));

  expect(half.length).toBeGreaterThan(MOST_PARTS / 3);
  expect(half.length).toBeLessThanOrEqual(MOST_PARTS / 2);

  const many = partsOf(...['One', 'Two', 'Three', 'Four'].map((title) => script(title, 100)));

  expect(many.length).toBeLessThanOrEqual(MOST_PARTS);
  expect(many.slice(0, half.length)).toEqual(half);
  expect(many.at(-1)).toMatchObject({ part: half.length, parts: half.length });
  expect(partsOf(script('Long', 1000)).length).toBeGreaterThan(MOST_PARTS);
});
