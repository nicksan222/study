import { expect, it } from 'vite-plus/test';

import { openCanvas } from '../../rendering/support/bun/canvas.ts';
import { SMALLEST_TEXT } from './canvas.ts';
import { setText } from './lettering.ts';

const room = { width: 616, height: 520 };

const set = (text: string, size: number, within = room) =>
  setText(openCanvas().context, text, within, { family: 'Study Serif', size, leading: 1.12 });

it('sets a heading a little smaller rather than leave a short word alone', () => {
  const { lines, size } = set('Close the book to remember it', 118);

  expect(lines).toEqual(['Close the', 'book to', 'remember it']);
  expect(size).toBeGreaterThanOrEqual(118 * 0.72);
});

it('keeps the size of a heading whose lines are even', () => {
  expect(set('Why is the sky red at sunset?', 98)).toMatchObject({
    size: 98,
    lines: ['Why is the', 'sky red at', 'sunset?']
  });
});

it('keeps a short word alone when evening out would cost too much size', () => {
  expect(set('It photosynthesises', 72)).toMatchObject({ lines: ['It', 'photosynthesises'] });
});

it('comes to the same setting again at the size it chose', () => {
  const first = set('Close the book to remember it', 118);

  expect(set('Close the book to remember it', first.size)).toEqual(first);
});

it('never evens lines out below the smallest readable size', () => {
  const { size } = set('Close the book to remember it', 34, { width: 176, height: 520 });

  expect(size).toBeGreaterThanOrEqual(SMALLEST_TEXT);
});
