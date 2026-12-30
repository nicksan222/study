import { expect, it } from 'vite-plus/test';

import { findSymbol } from './symbols.ts';

it.each([
  ['leaf', 'leaf'],
  ['Leaves', 'leaf'],
  ['light bulb', 'lightbulb'],
  ['human heart', 'heart'],
  ['test tube', 'test-tube'],
  ['tree-evergreen', 'tree-evergreen'],
  ['oak trees', 'tree'],
  ['glasses', 'eyeglasses'],
  ['battery', 'battery-full'],
  ['old map', 'map-trifold']
])('finds the drawing for "%s"', (words, name) => {
  expect(findSymbol(words)).toBe(name);
});

it.each([
  'tree of life',
  'black hole',
  'magnetic field',
  'ice age',
  'solar system',
  'battery cell',
  'red blood cell',
  'quark',
  ''
])('draws nothing for "%s", which it has no drawing of', (words) => {
  expect(findSymbol(words)).toBeUndefined();
});
