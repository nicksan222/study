import { expect, it } from 'vite-plus/test';

import { setCode } from './code-lines.ts';

const texts = (line: string, width = 616) =>
  setCode([line], { width, height: 600 }).lines[0]!.map(
    ({ text, indent }) => ' '.repeat(indent) + text
  );

it('breaks a long line outside its brackets, and indents what follows', () => {
  expect(texts('  return n * factorial(n - 1)')).toEqual([
    '  return n *',
    '      factorial(n - 1)'
  ]);
  expect(texts('total = sum(prices)')).toEqual(['total = sum(prices)']);
});

it('breaks at a space after letters that take two units of text', () => {
  expect(texts('say("🎉🎉🎉") + shout("bye")')).toEqual(['say("🎉🎉🎉") +', '    shout("bye")']);
});

it('keeps a line whole when it cannot be broken into two that fit', () => {
  expect(texts('averyveryverylongname()', 400)).toEqual(['averyveryverylongname()']);
});

it('breaks lines only for letters that get larger from it', () => {
  const short = ['x = 1', 'y = 2'];
  const long = ['def factorial(n):', '  return n * factorial(n - 1)'];
  const room = { width: 616, height: 600 };

  expect(setCode(short, room).lines.map(({ length }) => length)).toEqual([1, 1]);

  const set = setCode(long, room);

  expect(set.lines.map(({ length }) => length)).toEqual([1, 2]);
  expect(set.size).toBeGreaterThan(44);
  // Without the height for a further row, the letters stay as the width alone allows.
  expect(setCode(long, { width: 616, height: 100 }).lines.flat()).toHaveLength(2);
});
