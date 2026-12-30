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

/** Runs `draw` with a changed canvas and puts the canvas back as it was. */
export function apart(canvas: Canvas2D, draw: () => void): void {
  canvas.save();
  draw();
  canvas.restore();
}

/** How light a `#rrggbb` colour looks, from 0 to 1. */
function lightness(colour: string): number {
  const [red, green, blue] = [1, 3, 5].map((from) => {
    const part = Number.parseInt(colour.slice(from, from + 2), 16) / 255;

    return part <= 0.04 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** How well two `#rrggbb` colours can be told apart, from 1 to 21. */
export function contrast(one: string, other: string): number {
  const [low, high] = [lightness(one), lightness(other)].toSorted((a, b) => a - b) as [
    number,
    number
  ];

  return (high + 0.05) / (low + 0.05);
}

/** Of two colours, the one that stands out more against `behind`. */
export function clearer(behind: string, choices: readonly [string, string]): string {
  return contrast(choices[0], behind) >= contrast(choices[1], behind) ? choices[0] : choices[1];
}
