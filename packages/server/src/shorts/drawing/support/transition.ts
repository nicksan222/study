import { apart } from './canvas.ts';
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

/** Draws only what falls inside a rectangle. */
export function within(canvas: Canvas2D, area: [number, number, number, number], draw: () => void) {
  apart(canvas, () => {
    canvas.beginPath();
    canvas.rect(...area);
    canvas.clip();
    draw();
  });
}

export function shifted(canvas: Canvas2D, x: number, y: number, draw: () => void) {
  apart(canvas, () => {
    canvas.translate(x, y);
    draw();
  });
}
