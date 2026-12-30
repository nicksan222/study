import { expect, it } from 'vite-plus/test';

import { at } from './outline.ts';
import { firstPart } from './partial-line.ts';

const corner = [at(0, 0), at(30, 0), at(30, 10)];

it.for([
  ['nothing before it starts', 0, []],
  ['part of the first stretch', 0.5, [at(0, 0), at(20, 0)]],
  ['round the corner', 0.875, [at(0, 0), at(30, 0), at(30, 5)]],
  ['all of it, and no further', 2, corner]
] as const)('draws a line from its start: %s', ([, progress, drawn]) => {
  expect(firstPart(corner, progress)).toEqual(drawn);
});
