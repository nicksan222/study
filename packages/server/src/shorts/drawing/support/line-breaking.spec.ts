import { expect, it } from 'vite-plus/test';

import { evenLines, fillLines } from './line-breaking.ts';

/** Every letter is one wide, so a width is a number of letters. */
const breaking = (text: string, width: number, longest = width) => ({
  text,
  width,
  longest,
  widthOf: (words: string) => words.length
});

it.each([
  ['whole words', 'plants make sugar', 12, ['plants make', 'sugar']],
  ['lines the writer ended', 'one\ntwo', 20, ['one', 'two']],
  ['compounds at their mark', 'the cause-effect link', 11, ['the cause-', 'effect link']],
  ['a word wider than the line', 'photosynthesis', 8, ['photosy-', 'nthesis']],
  ['no stub of a broken word', 'abcdefghi', 8, ['abcdef-', 'ghi']],
  ['a script without spaces', '光合作用は植物の働き', 6, ['光合作用は', '植物の働き']],
  ['nothing at all', '  ', 5, ['']]
])('breaks %s', (_, text, width, lines) => {
  expect(fillLines(breaking(text, width))).toEqual(lines);
});

it('leaves a word whole when it may be as wide as it likes', () => {
  expect(fillLines(breaking('a photosynthesis', 6, Infinity))).toEqual(['a', 'photosynthesis']);
});

it('shares the words out instead of leaving one alone', () => {
  const text = breaking('Why is the sky red at sunset', 24);

  expect(fillLines(text)).toEqual(['Why is the sky red at', 'sunset']);
  expect(evenLines(text)).toEqual(['Why is the sky', 'red at sunset']);
});

it('loses no letter, however narrow the line', () => {
  const text = 'Rindfleischetikettierung 光合作用 e l’architettura';

  for (let width = 1; width < 30; width++)
    expect(evenLines(breaking(text, width)).join('').replace(/[\s-]/g, '')).toBe(
      text.replace(/\s/g, '')
    );
});
