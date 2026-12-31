/** Boxes, and dividing one into the places things go. */

import type { Point } from './outline.ts';

/** A rectangle given by its centre. */
export interface Box extends Point {
  readonly width: number;
  readonly height: number;
}

export function inset(box: Box, across: number, down = across): Box {
  return { ...box, width: box.width - 2 * across, height: box.height - 2 * down };
}

/** Divides a box into rows of equal height, no taller than `tallest`, kept together at its middle. */
export function rows(
  area: Box,
  count: number,
  { gap, tallest = Infinity }: { gap: number; tallest?: number }
): Box[] {
  const height = Math.min(tallest, (area.height - gap * (count - 1)) / count);
  const top = area.y - (height * count + gap * (count - 1)) / 2;

  return Array.from({ length: count }, (_, index) => ({
    x: area.x,
    y: top + height / 2 + index * (height + gap),
    width: area.width,
    height
  }));
}

/** Divides a box into columns of equal width. */
export function columns(area: Box, count: number, { gap }: { gap: number }): Box[] {
  const width = (area.width - gap * (count - 1)) / count;
  const left = area.x - area.width / 2;

  return Array.from({ length: count }, (_, index) => ({
    x: left + width / 2 + index * (width + gap),
    y: area.y,
    width,
    height: area.height
  }));
}

/** Splits a box in two, with `share` of the room above (or on the left) and the rest below. */
export function split(
  area: Box,
  share: number,
  { gap = 0, side = 'down' }: { gap?: number; side?: 'down' | 'across' } = {}
): readonly [Box, Box] {
  if (side === 'across') {
    const [left, right] = cut(area.x, area.width, share, gap);

    return [
      { ...area, x: left.middle, width: left.length },
      { ...area, x: right.middle, width: right.length }
    ];
  }

  const [above, below] = cut(area.y, area.height, share, gap);

  return [
    { ...area, y: above.middle, height: above.length },
    { ...area, y: below.middle, height: below.length }
  ];
}

/** Cuts a stretch of `length` around `middle` in two, and leaves a gap between them. */
function cut(middle: number, length: number, share: number, gap: number) {
  const start = middle - length / 2;
  const room = length - gap;
  const first = room * share;
  const rest = room - first;

  return [
    { middle: start + first / 2, length: first },
    { middle: start + first + gap + rest / 2, length: rest }
  ] as const;
}
