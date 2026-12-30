import { apart } from './canvas.ts';
import type { Stage } from './stage.ts';

/** Strokes an arm at one width in one colour. */
export type Limb = (width: number, colour: string) => void;

const SLEEVE = 56;

const OUTLINE = 5;

/** Strokes the arm in the colour of the line first, and the narrower cloth over it. */
export function outlinedSleeve(limb: Limb, cloth: string, line: string): void {
  limb(SLEEVE + 2 * OUTLINE, line);
  limb(SLEEVE, cloth);
}

/** An outlined sleeve in the colour of the background, with the cloth as a wash over it. */
export function washedSleeve(
  limb: Limb,
  cloth: string,
  { canvas, ground }: Stage,
  strength: number
): void {
  outlinedSleeve(limb, ground.sky[1], ground.ink);
  apart(canvas, () => {
    canvas.globalAlpha *= strength;
    limb(SLEEVE, cloth);
  });
}
