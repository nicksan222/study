import type { Box } from '../../drawing/support/layout.ts';
import type { Point } from '../../drawing/support/outline.ts';

/** The first `width` pixels of a box. */
export const leftPart = (box: Box, width: number): Box => ({
  ...box,
  x: box.x - (box.width - width) / 2,
  width
});

/** What is left of a box after its first `width` pixels. */
export const withoutLeft = (box: Box, width: number): Box => ({
  ...box,
  x: box.x + width / 2,
  width: box.width - width
});

/** The middle of a box, no taller than it is wide. */
export const squareIn = (box: Box): Box => ({ ...box, height: Math.min(box.height, box.width) });

/** The middle of the left edge. */
export const leftOf = ({ x, y, width }: Box): Point => ({ x: x - width / 2, y });

/** The middle of the right edge. */
export const rightOf = ({ x, y, width }: Box): Point => ({ x: x + width / 2, y });
