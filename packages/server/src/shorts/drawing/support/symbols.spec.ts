import { expect, it } from 'vite-plus/test';

import { openCanvas } from '../../rendering/support/bun/canvas.ts';
import { drawSymbol, findSymbol } from './symbols.ts';

it.each([
  ['leaf', 'leaf'],
  ['Leaves', 'leaf'],
  ['light bulb', 'lightbulb'],
  ['human heart', 'heart'],
  ['test tube', 'test-tube'],
  ['tree-evergreen', 'tree-evergreen'],
  ['oak trees', 'tree'],
  ['glasses', 'eyeglasses'],
  ['battery', 'car-battery'],
  ['old map', 'map-trifold']
])('finds the drawing for "%s", and can draw it', (words, name) => {
  const { context } = openCanvas();
  const found = findSymbol(words)!;

  expect(found).toBe(name);
  drawSymbol(context, found, { x: 360, y: 640, size: 400 }, { line: '#17130a', shade: '#ffd91a' });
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

/** The lightness of the shaded middle of a full-frame square drawing, on a dark ground. */
function shadedWith(line: string, shade: string): number {
  const { context } = openCanvas();

  context.fillStyle = '#1557b0';
  context.fillRect(0, 0, 720, 1280);
  drawSymbol(context, 'heart', { x: 360, y: 640, size: 400 }, { line, shade });

  return context.getImageData(360, 640, 1, 1).data[1]!;
}

it.each([
  ['the same colour as its lines', '#f2f8ff', '#f2f8ff'],
  ['a pale tint under pale lines', '#f6f3e6', '#fff0a3']
])('keeps the lines of a drawing visible against %s', (_, line, shade) => {
  expect(0xf8 - shadedWith(line, shade)).toBeGreaterThan(70);
});

it('shades a drawing fully when its lines stand out', () => {
  expect(shadedWith('#17130a', '#ffd91a')).toBe(0xd9);
});
