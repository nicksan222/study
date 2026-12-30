import { oval } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';

/** The red of what is wrong. */
export const WRONG = '#d5281b';

/** A cross on a disc, crossed out in two strokes as `progress` goes from 0 to 1. */
export function cross(stage: Stage, { x, y }: Point, radius: number, progress: number): void {
  const arm = radius * 0.38;

  stage.shape(oval(x, y, radius), { fill: WRONG, solid: true });

  for (const [stroke, side] of [-1, 1].entries())
    stage.line(
      [
        { x: x + arm * side, y: y - arm },
        { x: x - arm * side, y: y + arm }
      ],
      progress * 2 - stroke,
      stage.on(WRONG),
      radius * 0.24
    );
}

/** A question mark around `at`, `size` tall. As a shape it sits in its middle in any lettering. */
export function questionMark(stage: Stage, at: Point, size: number, colour: string): void {
  const p = placed(at, size / 100);
  const bow = (size / 100) * 24;
  const hook = `M${p(-24, -22)}A${bow} ${bow} 0 1 1 ${p(12, -1.2)}Q${p(0, 6)} ${p(0, 20)}`;

  stage.shape(hook, { line: colour, width: size * 0.13 });
  dot(stage, { x: at.x, y: at.y + size * 0.42 }, size * 0.085, colour);
}

/** An opening quotation mark around `at`, `size` tall. */
export function quotationMark(stage: Stage, at: Point, size: number, colour: string): void {
  const unit = size / 100;

  for (const side of [-1, 1]) {
    const centre = { x: at.x + side * 32 * unit, y: at.y + 18 * unit };
    const p = placed(centre, unit);

    dot(stage, centre, 24 * unit, colour);
    stage.shape(`M${p(-17, 0)}Q${p(-19, -40)} ${p(16, -52)}`, { line: colour, width: 14 * unit });
  }
}

/** A dot made of its own outline, which every technique draws in full colour. */
const dot = (stage: Stage, { x, y }: Point, radius: number, colour: string) =>
  stage.shape(oval(x, y, radius / 2), { line: colour, width: radius });

/** Writes points measured in `unit` from `at` as path data. */
const placed =
  ({ x, y }: Point, unit: number) =>
  (across: number, down: number) =>
    `${x + across * unit} ${y + down * unit}`;
