import type { HabitName } from '../../drawing/support/habits.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { at, outlineFrom, oval } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';

export const WRONG = '#d5281b';

export const CORRECT = '#2fae66';

/** Darker, so that the tick on it comes out light like the cross on `WRONG`. */
const CORRECT_IN_LIST = '#17804a';

/** A cross on a disc, crossed out in two strokes as `progress` goes from 0 to 1. */
export function cross(stage: Stage, { x, y }: Point, radius: number, progress: number): void {
  const arm = radius * 0.38;
  const colour = stage.on(WRONG);
  const width = radius * 0.24;
  const falling = [at(x - arm, y - arm), at(x + arm, y + arm)];
  const rising = [at(x + arm, y - arm), at(x - arm, y + arm)];

  stage.shape(oval(x, y, radius), { fill: WRONG, solid: true });
  stage.line(falling, progress * 2, colour, width);
  stage.line(rising, progress * 2 - 1, colour, width);
}

/** A tick, drawn from left to right as `progress` goes to 1. It goes on the colour for correct. */
export function tick(stage: Stage, middle: Point, size: number, progress: number): void {
  const place = hundredths(middle, size);
  const [start, foot, tip] = [place(-24, 2), place(-6, 20), place(26, -18)];

  stage.line([start, foot, tip], progress, stage.on(CORRECT), size * 0.11);
}

/** A tick or a cross that marks an entry of a list. */
interface Verdict {
  readonly colour: string;
  /** What is drawn on the disc, one stroke after the other, if the disc had a radius of 1. */
  readonly strokes: readonly (readonly Point[])[];
  readonly habit: HabitName;
}

/** A tick that nods along. */
export const RIGHT_ENTRY: Verdict = {
  colour: CORRECT_IN_LIST,
  strokes: [[at(-0.44, 0.02), at(-0.1, 0.36), at(0.46, -0.36)]],
  habit: 'rock'
};

/** A cross that shakes its head. */
export const WRONG_ENTRY: Verdict = {
  colour: WRONG,
  strokes: [
    [at(-0.36, -0.36), at(0.36, 0.36)],
    [at(0.36, -0.36), at(-0.36, 0.36)]
  ],
  habit: 'shake'
};

/** A tick or a cross on a disc that fills the width of `box`, with `progress` of it written. */
export function drawVerdict(stage: Stage, verdict: Verdict, box: Box, progress: number): void {
  const { colour, strokes, habit } = verdict;
  const radius = box.width / 2;
  const line = stage.on(colour);

  stage.idle(habit, box, () => {
    stage.shape(oval(box.x, box.y, radius), {
      fill: colour,
      line,
      width: 5,
      solid: true,
      full: true
    });

    for (const [index, stroke] of strokes.entries()) {
      const points = stroke.map(({ x, y }) => at(box.x + x * radius, box.y + y * radius));

      stage.line(points, progress * strokes.length - index, line, radius * 0.24);
    }
  });
}

/** A faint line between two rows of a surface. */
export const divider = (stage: Stage, { x, width }: Box, y: number, fill: string) =>
  stage.line([at(x - width / 2, y), at(x + width / 2, y)], 1, `${stage.on(fill)}59`, 4);

/** A question mark, `size` tall. It is drawn, because a written one is off-centre in some fonts. */
export function questionMark(stage: Stage, middle: Point, size: number, colour: string): void {
  const place = hundredths(middle, size);
  const [start, neck, bend, foot] = [place(-24, -22), place(12, -1.2), place(0, 6), place(0, 20)];
  const hookRadius = (size / 100) * 24;
  const hook = outlineFrom(start)
    .arc({ across: hookRadius, long: true, to: neck })
    .curve({ towards: bend, to: foot })
    .open();

  stage.shape(hook, { line: colour, width: size * 0.13 });
  dot(stage, place(0, 42), size * 0.085, colour);
}

/** An opening quotation mark, `size` tall: two dots, each with a tail that sweeps up and right. */
export function quotationMark(stage: Stage, middle: Point, size: number, colour: string): void {
  const unit = size / 100;
  const place = hundredths(middle, size);

  for (const centre of [place(-32, 18), place(32, 18)]) {
    const around = hundredths(centre, size);
    const tail = outlineFrom(around(-17, 0))
      .curve({ towards: around(-19, -40), to: around(16, -52) })
      .open();

    dot(stage, centre, 24 * unit, colour);
    stage.shape(tail, { line: colour, width: 14 * unit });
  }
}

/** A dot made of its own outline, which every technique draws in full colour. */
const dot = (stage: Stage, { x, y }: Point, radius: number, colour: string) =>
  stage.shape(oval(x, y, radius / 2), { line: colour, width: radius });

/** Places points from the middle of a mark, in hundredths of its size. */
const hundredths =
  ({ x, y }: Point, size: number) =>
  (across: number, down: number) =>
    at(x + across * (size / 100), y + down * (size / 100));
