import { SMALLEST_TEXT } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import { balancedLines, evenLines, fillLines } from './line-breaking.ts';
import type { Breaking } from './line-breaking.ts';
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
const STRANDED = 0.45;

/** and where other line breaks do not help, lettering may shrink to this share to take it back in, */
const TIDIED = 0.8;

/** but not below this size, where larger letters matter more than even lines. */
const LEAST_TIDIED = 40;

/** Letters of these scripts are as tall as their line, */
const TALL_LETTERS =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

/** so their lines are kept at least this far apart, whatever a style asks for. */
const TALL_LEADING = 1.16;

const settled = new Map<string, SetText>();

const MOST_SETTLED = 400;

export const fontOf = (family: FontFamily, size: number) =>
  `${size}px "${family}", "Study Sans", sans-serif`;

/**
 * Breaks and shrinks text until it fits the room, leaving the canvas set to that lettering. Words
 * stay whole as long as that keeps them comfortable to read. The last one is kept from standing
 * alone by other line breaks, by giving up a little size, or else by taking one line more. Set again
 * at the size it chose, text may still come out a little smaller, on fewer lines.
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
  const set = largest.stranded ? tidied(canvas, text, room, lettering, largest) : largest;

  canvas.font = fontOf(family, set.size);

  if (settled.size >= MOST_SETTLED) settled.clear();

  settled.set(key, set);

  return set;
}

/**
 * The text without a word alone on the last line, if giving up a little for that is enough: on fewer
 * lines, on as many, or on one more.
 */
function tidied(
  canvas: Canvas2D,
  text: string,
  room: Room,
  lettering: Pick<Lettering, 'family' | 'leading'>,
  largest: SetText
): SetText {
  const { size } = largest;
  const smallest = Math.min(size, Math.max(LEAST_TIDIED, size * TIDIED));
  const options = { ...lettering, size, smallest, whole: true, more: 0 };

  return (
    shrink(canvas, text, room, { ...options, most: largest.lines.length - 1 }) ??
    shrink(canvas, text, room, options) ??
    shrink(canvas, text, room, { ...options, smallest: size, more: 1 }) ??
    largest
  );
}

/** The largest setting that fits, or nothing when even the smallest size does not. */
function shrink(
  canvas: Canvas2D,
  text: string,
  room: Room,
  options: Pick<Lettering, 'family' | 'size' | 'leading'> & {
    smallest: number;
    whole: boolean;
    /** Only accepts lines of which the last is no word alone, this many more than are needed. */
    more?: number;
    /** The most lines to take. */
    most?: number;
  }
): SetText | undefined {
  const { family, size: largest, smallest, whole, more, most = Infinity } = options;
  const leading = leadingFor(text, options.leading);

  for (let size = largest; size >= smallest; size -= stepBelow(size)) {
    canvas.font = fontOf(family, size);

    const widthOf = (words: string) => canvas.measureText(words).width;
    const breaking = {
      text,
      width: room.width,
      longest: whole ? Infinity : room.width,
      widthOf
    };
    const filled = fillLines(breaking);
    const count = filled.length + (more ?? 0);
    const height = count * size * leading;
    const fits = count <= most && height <= room.height && isWithin(filled, breaking);

    if (fits || (size <= FLOOR && more === undefined)) {
      const set = laidOut(breaking, more);

      if (set) return { ...set, size, height: set.lines.length * size * leading };
    }
  }

  return undefined;
}

/** Large lettering shrinks in larger steps. */
const stepBelow = (size: number) => (size > 60 ? 4 : 2);

const isWithin = (lines: readonly string[], { width, widthOf }: Breaking) =>
  lines.every((line) => widthOf(line) <= width);

/** Even lines, or when told how many `more` to make, only ones that leave no word alone at the end. */
function laidOut(
  breaking: Breaking,
  more?: number
): Pick<SetText, 'lines' | 'width' | 'stranded'> | undefined {
  const { widthOf, width: measure } = breaking;
  const even = described(evenLines(breaking), widthOf);

  if (more === undefined || !even.stranded) return even;

  const balanced = balancedLines(breaking, more, measure * STRANDED);

  return balanced && described(balanced, widthOf);
}

function described(lines: readonly string[], widthOf: Breaking['widthOf']) {
  const width = Math.max(...lines.map(widthOf));

  return { lines, width, stranded: lines.length > 1 && widthOf(lines.at(-1)!) < width * STRANDED };
}

const leadingFor = (text: string, wanted = 1.16) =>
  TALL_LETTERS.test(text) ? Math.max(wanted, TALL_LEADING) : wanted;

/** Writes set text into its box, and returns the part of the box it takes. */
export function write(canvas: Canvas2D, set: SetText, box: Box, lettering: Lettering): Box {
  const { align = 'center', sits = 'middle', colour } = lettering;
  const x = box.x + { left: -box.width / 2, center: 0, right: box.width / 2 }[align];
  const spare = {
    top: -(box.height - set.height) / 2,
    middle: 0,
    bottom: (box.height - set.height) / 2
  };
  const top = box.y - set.height / 2 + spare[sits];
  const step = set.height / set.lines.length;

  canvas.fillStyle = colour;
  canvas.textAlign = align;
  canvas.textBaseline = 'middle';
  set.lines.forEach((line, index) => {
    canvas.fillText(line, x, top + (index + 0.5) * step);
  });

  return {
    x: x + { left: set.width / 2, center: 0, right: -set.width / 2 }[align],
    y: top + set.height / 2,
    width: set.width,
    height: set.height
  };
}
