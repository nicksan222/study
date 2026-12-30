import { SMALLEST_TEXT } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import { evenLines, fillLines } from './line-breaking.ts';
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

type Room = Pick<Box, 'width' | 'height'>;

export interface SetText {
  readonly size: number;
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
  /** Whether the last line is a short word on its own. */
  readonly stranded: boolean;
}

/** Nothing sensible fits a room that needs lettering smaller than this. */
const FLOOR = 8;

/** Words are only broken once they would have to shrink past this share of the wanted size, */
const COMFORTABLE = 0.55;

/** or past this size, which is large enough for any word to be better whole than larger. */
const LARGE_ENOUGH = 56;

/** A last line shorter than this share of the longest looks left behind, */
const STRANDED = 0.35;

/** and lettering may shrink to this share of its size to take it back in. */
const TIDIED = 0.72;

const settled = new Map<string, SetText>();

const MOST_SETTLED = 400;

export const fontOf = (family: FontFamily, size: number) =>
  `${size}px "${family}", "Study Sans", sans-serif`;

/**
 * Breaks and shrinks text until it fits the room, leaving the canvas set to that lettering. Words
 * stay whole as long as that keeps them comfortable to read, and a little size is given up to keep
 * the last one from standing alone. Set again at the size it chose, text comes out the same.
 */
export function setText(
  canvas: Canvas2D,
  text: string,
  room: Room,
  lettering: Pick<Lettering, 'family' | 'size' | 'leading'>
): SetText {
  const { family, size, leading } = lettering;
  const key = [family, size, leading, room.width, room.height, text].join('|');
  const known = settled.get(key);

  if (known) {
    canvas.font = fontOf(family, known.size);

    return known;
  }

  const comfortable = Math.max(SMALLEST_TEXT, Math.min(size * COMFORTABLE, LARGE_ENOUGH));
  const largest =
    shrink(canvas, text, room, { ...lettering, smallest: comfortable, whole: true }) ??
    shrink(canvas, text, room, { ...lettering, size: comfortable, smallest: 0, whole: false })!;
  const set = largest.stranded
    ? (tidied(canvas, text, room, lettering, largest) ?? largest)
    : largest;

  canvas.font = fontOf(family, set.size);

  if (settled.size >= MOST_SETTLED) settled.clear();

  settled.set(key, set);

  return set;
}

/** The text a little smaller, if that leaves no word alone on the last line. */
const tidied = (
  canvas: Canvas2D,
  text: string,
  room: Room,
  lettering: Pick<Lettering, 'family' | 'leading'>,
  { size }: SetText
) =>
  shrink(canvas, text, room, {
    ...lettering,
    size,
    smallest: Math.max(SMALLEST_TEXT, size * TIDIED),
    whole: true,
    tidy: true
  });

/** The largest setting that fits, or nothing when even the smallest size does not. */
function shrink(
  canvas: Canvas2D,
  text: string,
  room: Room,
  options: Pick<Lettering, 'family' | 'size' | 'leading'> & {
    smallest: number;
    whole: boolean;
    tidy?: boolean;
  }
): SetText | undefined {
  const { family, size: largest, leading = 1.16, smallest, whole, tidy } = options;

  for (let size = largest; size >= smallest; size -= size > 60 ? 4 : 2) {
    canvas.font = fontOf(family, size);

    const widthOf = (words: string) => canvas.measureText(words).width;
    const breaking = {
      text,
      width: room.width,
      longest: whole ? Infinity : room.width,
      widthOf
    };
    const filled = fillLines(breaking);
    const height = filled.length * size * leading;
    const fits = height <= room.height && filled.every((line) => widthOf(line) <= room.width);

    if (fits || size <= FLOOR) {
      const lines = evenLines(breaking);
      const width = Math.max(...lines.map(widthOf));
      const stranded = lines.length > 1 && widthOf(lines.at(-1)!) < width * STRANDED;

      if (!(tidy && stranded)) return { size, lines, width, height, stranded };
    }
  }

  return undefined;
}

/** Writes set text into its box, and returns the part of the box it takes. */
export function write(canvas: Canvas2D, set: SetText, box: Box, lettering: Lettering): Box {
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

  return {
    x: x + { left: set.width / 2, center: 0, right: -set.width / 2 }[align],
    y: top + set.height / 2,
    width: set.width,
    height: set.height
  };
}
