/** What people say in a scene: when each part is spoken, and the speech bubbles it is written in. */

import { apart } from '../../drawing/support/canvas.ts';
import { inset } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { during, ease, sway } from '../../drawing/support/motion.ts';
import { at, polygon } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { measure } from './room.ts';
import { sameSize } from './same-size.ts';

/** The side of the scene someone is on: -1 is left, 1 is right. */
export type Side = -1 | 1;

const PADDING = { across: 38, down: 32 };

/** Between one bubble and the next. */
const GAP = 44;

/** Room to spare beside the words, so that they break into the same lines as when measured. */
const SLACK = 4;

/** How far a part of what is said is being spoken, from 0 to 1, with a soft start and end. */
export function voiced(stage: Stage, index: number, count: number): number {
  const { time } = stage.moment;
  const over = index + 1 < count ? during(time, stage.cue(index + 1, count), 0.4) : 0;

  return ease(during(time, stage.cue(index, count), 0.4)) * ease(1 - over);
}

/**
 * Bubbles that fit what is said in them, one under the other around the middle of `room`. Each
 * keeps to the side of whoever says it, and `size` is that of the words in all of them.
 */
export function bubblesFor(
  stage: Stage,
  room: Box,
  lines: readonly { readonly text: string; readonly side: Side }[]
): { size: number; boxes: readonly Box[] } {
  const tallest = (room.height - GAP * (lines.length - 1)) / lines.length;
  const inside = { width: 520, height: tallest - PADDING.down * 2 };
  const texts = lines.map(({ text }) => text);
  const size = sameSize(stage, texts, inside, { size: 130 });
  const written = texts.map((text) => measure(stage, text, inside, { size }));
  const heights = written.map(({ height }) => height + PADDING.down * 2);
  const spare = tallest * lines.length - heights.reduce((sum, height) => sum + height, 0);
  let top = room.y - room.height / 2 + spare / 2;

  const boxes = lines.map(({ side }, index): Box => {
    const width = Math.max(200, written[index]!.width + PADDING.across * 2 + SLACK);
    const height = heights[index]!;
    const x = room.x + side * (room.width / 2 - width / 2);
    const y = top + height / 2;

    top += height + GAP;

    return { x, y, width, height };
  });

  return { size, boxes };
}

interface Bubble {
  readonly side: Side;
  readonly fill: string;
  readonly size: number;
  /** How far its words are being spoken, from 0 to 1. */
  readonly voice: number;
}

/** Words someone says, on a surface with a tail that wags while they are spoken. */
export function drawBubble(
  stage: Stage,
  text: string,
  box: Box,
  { side, fill, size, voice }: Bubble
): void {
  const root = at(box.x + side * (box.width / 2 - 60), box.y + box.height / 2 - 6);
  const wagging = 14 * voice * sway(stage.moment.time, { every: 0.9 });
  const tail = polygon([
    at(root.x - 26, root.y),
    at(root.x + side * 34, root.y + 34),
    at(root.x + 26, root.y)
  ]);

  apart(stage.canvas, () => {
    stage.zoom(root, 1, wagging);
    stage.shape(tail, { fill, solid: true });
  });
  stage.surface(box, fill, true);
  stage.words(text, inset(box, PADDING.across, PADDING.down), { on: fill, size, align: 'left' });
}
