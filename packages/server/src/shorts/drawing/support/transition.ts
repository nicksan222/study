import type { Canvas2D } from './canvas.ts';
import type { Style } from './style.ts';

/** How long one scene takes to replace the other, in seconds. */
export const TRANSITION = 0.4;

export interface Change {
  readonly canvas: Canvas2D;
  readonly style: Style;
  /** From 0, with only the scene that leaves, to 1. */
  readonly progress: number;
  leaving(): void;
  arriving(): void;
}
