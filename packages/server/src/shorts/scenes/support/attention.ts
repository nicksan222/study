import { apart } from '../../drawing/support/canvas.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { spell } from '../../drawing/support/motion.ts';
import { rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';

/**
 * Swells a mark around `at`, by the share `most`, while part `index`, which it stands for, is
 * talked about.
 */
export function swelling(
  stage: Stage,
  index: number,
  count: number,
  at: Point,
  draw: () => void,
  most = 0.07
): void {
  apart(stage.canvas, () => {
    stage.zoom(at, 1 + most * stage.emphasis(index, count));
    draw();
  });
}

/** One of many marks, which swells for a moment as a wave gets to it, `delay` seconds along. */
export function rippling(
  stage: Stage,
  at: Point,
  delay: number,
  most: number,
  draw: () => void
): void {
  const wave = spell(stage.moment.time - delay, { every: 3.2, share: 0.25 });

  apart(stage.canvas, () => {
    stage.zoom(at, 1 + most * stage.awake * wave);
    draw();
  });
}

/** A light over part `index` that breathes while it is talked about. What is written there keeps still. */
export function spotlight(
  stage: Stage,
  index: number,
  count: number,
  box: Box,
  colour: string
): void {
  apart(stage.canvas, () => {
    stage.canvas.globalAlpha *= 0.3 * stage.emphasis(index, count);
    stage.canvas.fillStyle = colour;
    stage.canvas.fill(new Path2D(rectangle(box, stage.style.corner)));
  });
}

/** A dot that runs round the edge of part `index` for as long as the narrator is on it. */
export function circledByDot(stage: Stage, index: number, count: number, box: Box): void {
  const [left, top] = [box.x - box.width / 2, box.y - box.height / 2];
  const [right, bottom] = [left + box.width, top + box.height];
  const start = { x: left, y: top };
  const edge = [
    start,
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
    start
  ];
  const nextPart = index + 1 < count ? stage.progress(index + 1, count) : 0;
  // A line that is not complete has no dot, so this takes it away once the next part comes.
  const progress = stage.progress(index, count) - nextPart * 0.1;

  stage.travel(edge, progress, { radius: 11, seconds: 5, seed: index });
}

/** The colour that lights a filled shape without its words getting harder to read. */
export function lightOn(stage: Stage, fill: string): string {
  // A fill that is only sketched leaves room for more of its own colour.
  if (!stage.style.technique.coversWithFill) return fill;

  const [dark, light] = stage.style.on;

  return stage.on(fill) === dark ? light : dark;
}
