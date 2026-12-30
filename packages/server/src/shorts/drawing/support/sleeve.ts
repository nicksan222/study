import { apart } from './canvas.ts';
import type { Stage } from './stage.ts';

/** Strokes an arm at one width in one colour. */
export type Limb = (width: number, colour: string) => void;

export function outlinedSleeve(limb: Limb, cloth: string, line: string): void {
  limb(66, line);
  limb(56, cloth);
}

/** Coloured in lightly over the board, as the rest of the drawing is. */
export function washedSleeve(
  limb: Limb,
  cloth: string,
  { canvas, ground }: Stage,
  strength: number
): void {
  outlinedSleeve(limb, ground.sky[1], ground.ink);
  apart(canvas, () => {
    canvas.globalAlpha *= strength;
    limb(56, cloth);
  });
}
