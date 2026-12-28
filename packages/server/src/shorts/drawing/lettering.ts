import { SMALLEST_TEXT } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import type { Box } from './outline.ts';
import type { FontFamily } from './style.ts';

export interface Lettering {
  readonly family: FontFamily;
  /** The size to use when there is room; it shrinks until the text fits. */
  readonly size: number;
  readonly colour: string;
  readonly align?: 'left' | 'center' | 'right' | undefined;
  /** Where the lines sit in a box taller than they are. */
  readonly sits?: 'top' | 'middle' | 'bottom' | undefined;
  readonly leading?: number | undefined;
}

export interface SetText {
  readonly size: number;
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
}

const FLOOR = 8;

export const fontOf = (family: FontFamily, size: number) =>
  `${size}px "${family}", "Study Sans", sans-serif`;

/** Breaks and shrinks text until it fits the room, leaving the canvas set to that lettering. */
export function setText(
  canvas: Canvas2D,
  text: string,
  room: { readonly width: number; readonly height: number },
  { family, size: largest, leading = 1.16 }: Pick<Lettering, 'family' | 'size' | 'leading'>
): SetText {
  for (let size = largest; ; size -= size > 60 ? 4 : 2) {
    canvas.font = fontOf(family, size);

    const lines = wrap(canvas, text, room.width);
    const width = Math.max(...lines.map((line) => canvas.measureText(line).width));
    const height = lines.length * size * leading;

    if ((width <= room.width && height <= room.height) || size <= FLOOR)
      return { size, lines, width, height };
  }
}

/** Writes set text into its box. */
export function write(canvas: Canvas2D, set: SetText, box: Box, lettering: Lettering): void {
  const { align = 'center', sits = 'middle', leading = 1.16, colour } = lettering;
  const x = box.x + { left: -box.width / 2, center: 0, right: box.width / 2 }[align];
  const spare = {
    top: -(box.height - set.height) / 2,
    middle: 0,
    bottom: (box.height - set.height) / 2
  };
  const top = box.y - set.height / 2 + spare[sits];

  canvas.fillStyle = colour;
  canvas.textAlign = align;
  canvas.textBaseline = 'middle';
  set.lines.forEach((line, index) => {
    canvas.fillText(line, x, top + (index + 0.5) * set.size * leading);
  });
}

export const legible = (size: number) => size >= SMALLEST_TEXT;

/** Breaks at spaces, and evens the lines out so that none is left with a single short word. */
function wrap(canvas: Canvas2D, text: string, width: number): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines = greedy(canvas, paragraph, width);

    if (lines.length < 2 || lines.length > 5) return lines;

    let [narrow, wide] = [width * 0.55, width];

    while (wide - narrow > 8) {
      const middle = (narrow + wide) / 2;
      const tried = greedy(canvas, paragraph, middle);
      const fits = tried.every((line) => canvas.measureText(line).width <= middle);

      if (fits && tried.length === lines.length) wide = middle;
      else narrow = middle;
    }

    return greedy(canvas, paragraph, wide);
  });
}

function greedy(canvas: Canvas2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';

  for (const word of text.split(/\s+/)) {
    const longer = line ? `${line} ${word}` : word;

    if (line && canvas.measureText(longer).width > width) {
      lines.push(line);
      line = word;
    } else line = longer;
  }

  return [...lines, line];
}
