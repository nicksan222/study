import { expect, it } from 'vite-plus/test';

import { captionLines } from './captions.ts';

const shown = (text: string) =>
  captionLines(text, 10, 0).map(({ words }) => words.map((word) => word.text).join(' '));

it('shows a few words at a time and starts each sentence afresh', () => {
  expect(shown('Plants eat light. They turn it into sugar and oxygen.')).toEqual([
    'Plants eat light.',
    'They turn it into',
    'sugar and oxygen.'
  ]);
});

it('leaves no word to flash by on its own', () => {
  expect(shown('We use all of it. That makes the bread rise in the oven.')).toEqual([
    'We use all of it.',
    'That makes the bread',
    'rise in the oven.'
  ]);
});

it.each([
  'Electroencephalographically immunoelectrophoresis',
  'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft',
  '植物は光合成によって太陽の光から糖と酸素を作り出し、私たちの命を支えています。'
])('keeps every caption short enough to read: %s', (text) => {
  const lines = shown(text);

  expect(lines.length).toBeGreaterThan(1);
  expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(24);
  expect(lines.join('').replace(/[\s-]/g, '')).toBe(text.replace(/\s/g, ''));
});

it('speaks the words in order, within the time they take', () => {
  const starts = captionLines('One two three four five six', 6, 2).flatMap(({ words }) =>
    words.map(({ start }) => start)
  );

  expect(starts).toEqual(starts.toSorted((a, b) => a - b));
  expect(starts[0]).toBe(2);
  expect(starts.at(-1)).toBeLessThan(8);
});
