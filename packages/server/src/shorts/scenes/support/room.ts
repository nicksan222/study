import { FRAME, apart } from '../../drawing/support/canvas.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { setText } from '../../drawing/support/lettering.ts';
import type { SetText } from '../../drawing/support/lettering.ts';
import { during, settle, sway } from '../../drawing/support/motion.ts';
import { polygon } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { body } from './same-size.ts';

// The sides of the area scenes draw in.

export const TOP = AREA.y - AREA.height / 2;

export const BOTTOM = AREA.y + AREA.height / 2;

export const LEFT = AREA.x - AREA.width / 2;

export const RIGHT = AREA.x + AREA.width / 2;

/** The part of the area between two heights, as wide as the area unless it says otherwise. */
export const between = (from: number, to: number, width = AREA.width): Box => ({
  ...AREA,
  width,
  y: (from + to) / 2,
  height: to - from
});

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
export function ground(stage: Stage, fill: string, at: number, lean: number): void {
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

/** How words will come out in a room, for what is drawn before them and has to fit around them. */
export function measure(
  stage: Stage,
  text: string,
  room: Pick<Box, 'width' | 'height'>,
  { size, display = false }: { size: number; display?: boolean }
): SetText {
  const { family, leading } = stage.style.display;

  return setText(stage.canvas, text, room, display ? { family, leading, size } : body(stage, size));
}
