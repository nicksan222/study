import type { Box } from './layout.ts';

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** A vertical video, tall enough for a phone and small enough to keep in the library. */
export const FRAME = { width: 720, height: 1280 } as const;

/** Lettering smaller than this cannot be read on a phone. */
export const SMALLEST_TEXT = 32;

export interface Picture {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

/** Where a box ends up in the frame when it is drawn on the canvas as it is now. */
export function inFrame(canvas: Canvas2D, { x, y, width, height }: Box): Box {
  const { a, b, c, d, e, f } = canvas.getTransform();

  return {
    x: a * x + c * y + e,
    y: b * x + d * y + f,
    width: width * Math.hypot(a, b),
    height: height * Math.hypot(c, d)
  };
}

/** Runs `draw` with a changed canvas and puts the canvas back as it was. */
export function apart(canvas: Canvas2D, draw: () => void): void {
  canvas.save();
  draw();
  canvas.restore();
}

/** Draws only what falls inside a rectangle. */
export function within(
  canvas: Canvas2D,
  { left, top, width, height }: { left: number; top: number; width: number; height: number },
  draw: () => void
): void {
  apart(canvas, () => {
    canvas.beginPath();
    canvas.rect(left, top, width, height);
    canvas.clip();
    draw();
  });
}

/** Draws something `x` further right and `y` further down. */
export function shifted(canvas: Canvas2D, x: number, y: number, draw: () => void): void {
  apart(canvas, () => {
    canvas.translate(x, y);
    draw();
  });
}

/** How much light a red, green or blue value gives off, both from 0 to 1. */
const lightOf = (value: number) =>
  value <= 0.04 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

/** How light a `#rrggbb` colour looks, from 0 to 1. The eye is most sensitive to green. */
function lightness(colour: string): number {
  const light = (start: number) =>
    lightOf(Number.parseInt(colour.slice(start, start + 2), 16) / 255);

  return 0.2126 * light(1) + 0.7152 * light(3) + 0.0722 * light(5);
}

/** How well two `#rrggbb` colours can be told apart, from 1 to 21, as web accessibility rules do. */
export function contrast(one: string, other: string): number {
  const both = [lightness(one), lightness(other)];

  return (Math.max(...both) + 0.05) / (Math.min(...both) + 0.05);
}

/** Of two colours, the one that stands out more against `behind`. */
export function clearer(behind: string, choices: readonly [string, string]): string {
  return contrast(choices[0], behind) >= contrast(choices[1], behind) ? choices[0] : choices[1];
}
