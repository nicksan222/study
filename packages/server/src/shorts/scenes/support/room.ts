import { FRAME, apart } from '../../drawing/support/canvas.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { during, settle, sway } from '../../drawing/support/motion.ts';
import { polygon } from '../../drawing/support/outline.ts';
import { AREA, LEFT, RIGHT } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';

/** Sheets reach a little past the area, because what is written on them keeps clear of the edge. */
export const SHEET_WIDTH = AREA.width + 24;

/** The width of sheets for comparisons, tables and code, which need every bit of it. */
export const WIDE_SHEET_WIDTH = AREA.width + 32;

/** The part of the area between two heights, as wide as the area unless it says otherwise. */
export const between = (from: number, to: number, width = AREA.width): Box => ({
  ...AREA,
  width,
  y: (from + to) / 2,
  height: to - from
});

/** The middle of something `width` wide, as near to `x` as it can be without leaving the area. */
export const insideArea = (x: number, width: number) =>
  Math.min(RIGHT - width / 2, Math.max(LEFT + width / 2, x));

/** A band of colour from one side of the frame to the other, leaning, `lean` higher at the right. */
export function band(stage: Stage, fill: string, from: number, to: number, lean: number): void {
  // Goes past the sides of the frame, so that no end shows when the band tips.
  const beyond = 30;
  const [left, right] = [-beyond, FRAME.width + beyond];

  stage.shape(
    polygon([
      { x: left, y: from + lean / 2 },
      { x: right, y: from - lean / 2 },
      { x: right, y: to - lean / 2 },
      { x: left, y: to + lean / 2 }
    ]),
    { fill, solid: true }
  );
}

/** A band from `at` down past the foot of the frame, whose edge tips slowly from side to side. */
export function drawFloor(stage: Stage, fill: string, at: number, lean: number): void {
  const tipping = 1.5 * stage.awake * sway(stage.moment.time, { every: 4 });

  apart(stage.canvas, () => {
    stage.zoom({ x: AREA.x, y: at }, 1, tipping);
    band(stage, fill, at, FRAME.height + 60, lean);
  });
}

/** How far beside its place a thing is that slides in from outside the frame, `from` seconds on. */
export const aside = ({ moment }: Stage, from: number) =>
  FRAME.width * 1.1 * (1 - settle(during(moment.time, from, 0.5)));

/** Short words may grow past the usual size of a title when they have a scene to themselves. */
export const loud = ({ style }: Stage) => Math.min(230, style.display.largest * 1.6);
