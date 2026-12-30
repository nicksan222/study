import { SMALLEST_TEXT } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import type { Box } from './layout.ts';
import { balancedLines, evenLines, fillLines } from './line-breaking.ts';
import type { Breaking } from './line-breaking.ts';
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

/** Text broken into lines at a size that fits. */
export interface SetText {
  readonly size: number;
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
  /** Whether the last line is a short word on its own. */
  readonly stranded: boolean;
}

/** Text this small is set whether it fits or not, since no smaller size would help. */
const FLOOR = 8;

/** Words stay whole while their lettering is at least this share of the wanted size. */
const COMFORTABLE = 0.55;

/** Lettering this large is comfortable to read, whatever share of the wanted size it is. */
const LARGE_ENOUGH = 56;

/** A last line shorter than this share of the longest looks left behind. */
const STRANDED = 0.45;

/** Lettering may shrink to this share of its size to keep a last word from standing alone. */
const TIDIED = 0.8;

/** Below this size, larger letters matter more than taking in a last word. */
const LEAST_TIDIED = 40;

/** Letters of these scripts are as tall as their line. */
const TALL_LETTERS =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

/** How far apart lines are unless a style says otherwise. Those of tall letters are never closer. */
const USUAL_LEADING = 1.16;

/** Scenes set the same text again in every frame. */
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
  { family, size, leading }: Pick<Lettering, 'family' | 'size' | 'leading'>
): SetText {
  const key = [family, size, leading, room.width, room.height, text].join('|');
  let set = settled.get(key);

  if (!set) {
    set = bestSetting({ canvas, text, room, family, leading: leadingFor(text, leading) }, size);

    if (settled.size >= MOST_SETTLED) settled.clear();

    settled.set(key, set);
  }

  canvas.font = fontOf(family, set.size);

  return set;
}

const leadingFor = (text: string, wanted = USUAL_LEADING) =>
  TALL_LETTERS.test(text) ? Math.max(wanted, USUAL_LEADING) : wanted;

/** What is to be set, and where. */
interface Job {
  readonly canvas: Canvas2D;
  readonly text: string;
  readonly room: Room;
  readonly family: FontFamily;
  readonly leading: number;
}

/** The sizes to try, from `size` down to `smallest`, and what to accept. */
interface Attempt {
  readonly size: number;
  readonly smallest: number;
  /** Whether words must stay whole. */
  readonly whole: boolean;
  /** Accepts only lines that leave no word alone at the end. Without it any lines do. */
  readonly tidy?: Tidy;
}

interface Tidy {
  /** How many more lines to take than are needed. */
  readonly extra: number;
  /** How many lines there may be. */
  readonly most?: number;
}

function bestSetting(job: Job, size: number): SetText {
  const comfortable = Math.max(SMALLEST_TEXT, Math.min(size * COMFORTABLE, LARGE_ENOUGH));
  const largest =
    shrink(job, { size, smallest: comfortable, whole: true }) ??
    shrink(job, { size: comfortable, smallest: 0, whole: false })!;

  return largest.stranded ? (tidied(job, largest) ?? largest) : largest;
}

/**
 * The text without a word alone on the last line, if giving up a little for that is enough: on fewer
 * lines, on as many, or on one more.
 */
function tidied(job: Job, { size, lines }: SetText): SetText | undefined {
  const smallest = Math.min(size, Math.max(LEAST_TIDIED, size * TIDIED));
  const smaller = { size, smallest, whole: true };
  const sameSize = { size, smallest: size, whole: true };

  return (
    shrink(job, { ...smaller, tidy: { extra: 0, most: lines.length - 1 } }) ??
    shrink(job, { ...smaller, tidy: { extra: 0 } }) ??
    shrink(job, { ...sameSize, tidy: { extra: 1 } })
  );
}

/** The largest setting that fits, or nothing when even the smallest size does not. */
function shrink(job: Job, attempt: Attempt): SetText | undefined {
  for (let { size } = attempt; size >= attempt.smallest; size -= stepBelow(size)) {
    const set = setAt(size, job, attempt);

    if (set) return set;
  }

  return undefined;
}

/** Large lettering shrinks in larger steps. */
const stepBelow = (size: number) => (size > 60 ? 4 : 2);

/** The text at one size, or nothing when it does not fit or is not tidy enough. */
function setAt(size: number, job: Job, { whole, tidy }: Attempt): SetText | undefined {
  const { canvas, text, room, family } = job;

  canvas.font = fontOf(family, size);

  const breaking: Breaking = {
    text,
    width: room.width,
    longest: whole ? Infinity : room.width,
    widthOf: (words) => canvas.measureText(words).width
  };
  const lastResort = size <= FLOOR && !tidy;

  if (!lastResort && !fits(size, job, breaking, tidy)) return undefined;

  const measured = tidy
    ? tidyLines(breaking, tidy.extra)
    : measureLines(evenLines(breaking), breaking);

  return measured && { ...measured, size, height: measured.lines.length * size * job.leading };
}

/** Whether the lines the text needs, and any `extra` ones, stay inside the room. */
function fits(
  size: number,
  { room, leading }: Job,
  breaking: Breaking,
  { extra, most = Infinity }: Tidy = { extra: 0 }
): boolean {
  const filled = fillLines(breaking);
  const count = filled.length + extra;

  return (
    count <= most &&
    count * size * leading <= room.height &&
    filled.every((line) => breaking.widthOf(line) <= room.width)
  );
}

/** Even lines, on `extra` more than are needed if that is what it takes to leave no word alone. */
function tidyLines(breaking: Breaking, extra: number) {
  const even = measureLines(evenLines(breaking), breaking);

  if (!even.stranded) return even;

  const balanced = balancedLines(breaking, extra, breaking.width * STRANDED);

  return balanced && measureLines(balanced, breaking);
}

/** How wide the lines come out, and whether the last one is left behind. */
function measureLines(lines: readonly string[], { widthOf }: Breaking) {
  const width = Math.max(...lines.map(widthOf));

  return { lines, width, stranded: lines.length > 1 && widthOf(lines.at(-1)!) < width * STRANDED };
}

/** Writes set text into its box, and returns the part of the box it takes. */
export function write(canvas: Canvas2D, set: SetText, box: Box, lettering: Lettering): Box {
  const { align = 'center', sits = 'middle', colour } = lettering;
  const { width, height, lines } = set;
  const spare = (box.height - height) / 2;
  const top = box.y - height / 2 + { top: -spare, middle: 0, bottom: spare }[sits];
  const edge = {
    left: box.x - box.width / 2,
    center: box.x,
    right: box.x + box.width / 2
  }[align];
  const middle = { left: edge + width / 2, center: edge, right: edge - width / 2 }[align];
  const lineHeight = height / lines.length;

  canvas.fillStyle = colour;
  canvas.textAlign = align;
  canvas.textBaseline = 'middle';
  lines.forEach((line, index) => {
    canvas.fillText(line, edge, top + (index + 0.5) * lineHeight);
  });

  return { x: middle, y: top + height / 2, width, height };
}
