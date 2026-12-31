import { expect, test } from 'vite-plus/test';

import { sourceIdSchema } from '#api/ids';

import { fittingPrompt, numbersOf } from './short-picture.ts';

const MEGABYTE = 1024 * 1024;

const picture = (mime = 'image/png', bytes = 1000) => ({
  id: sourceIdSchema.parse(1n),
  description: 'Clouds',
  mime,
  bytes
});

const small = picture();

const large = picture('image/png', 3.4 * MEGABYTE);

test.each([
  [
    'at most twelve pictures',
    Array.from({ length: 14 }, () => small),
    numbersOf(Array(12).fill(small))
  ],
  ['formats every provider reads', [picture('image/avif'), small, picture('image/bmp')], [2]],
  ['no picture that is too large', [picture('image/jpeg', 4 * MEGABYTE), small], [2]],
  ['pictures that fit together', [large, large, large, large, small], [1, 2, 3, 5]]
])('a prompt shows %s', (_name, pictures, shown) => {
  expect(fittingPrompt(numbersOf(pictures), pictures)).toEqual(shown);
});
