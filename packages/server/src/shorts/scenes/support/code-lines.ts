import type { Box } from '../../drawing/support/outline.ts';

/** How wide a letter of the code lettering is, next to its height. */
export const LETTER = 0.605;

/** Tall enough to read at a glance, so that a line is not broken for even larger letters. */
const COMFORTABLE = 44;

/** Broken lines are set no larger than this, */
const LARGEST_BROKEN = 60;

/** and lines that are whole no larger than this. */
const LARGEST = 120;

/** What the rows of one line are apart, next to the height of the letters. */
export const ROW = 1.35;

/** How much further what continues a line is indented. */
const HANGING = 4;

export interface CodeRow {
  readonly text: string;
  /** How many letters it is indented by. */
  readonly indent: number;
}

export interface CodeSetting {
  readonly size: number;
  /** The rows each line is broken into. */
  readonly lines: readonly (readonly CodeRow[])[];
}

/** A line in one row, or in two when it is longer than `most` letters; nothing if that is not enough. */
export function brokenLine(line: string, most: number): readonly CodeRow[] | undefined {
  const text = line.trim();
  const indent = text ? line.length - line.trimStart().length : 0;

  if (indent + text.length <= most) return [{ text, indent }];

  const [best] = breaksOf(text)
    .map(({ at, depth }) => {
      const rows = [
        { text: text.slice(0, at), indent },
        { text: text.slice(at + 1), indent: indent + HANGING }
      ];

      return { rows, depth, longest: longestOf(rows) };
    })
    .filter(({ longest }) => longest <= most)
    .toSorted((one, other) => one.depth - other.depth || one.longest - other.longest);

  return best?.rows;
}

/** The spaces a line can be broken at, and how many brackets are open there. */
function breaksOf(text: string): { at: number; depth: number }[] {
  let depth = 0;

  return [...text.matchAll(/[()[\]{} ]/g)].flatMap(({ 0: letter, index: at }) => {
    if ('([{'.includes(letter)) depth++;

    if (')]}'.includes(letter)) depth--;

    return letter === ' ' ? [{ at, depth }] : [];
  });
}

const longestOf = (rows: readonly CodeRow[]) =>
  Math.max(1, ...rows.map(({ text, indent }) => indent + text.length));

/**
 * The largest letters for code in a room. Lines stay whole while they are comfortable to read that
 * way; else long ones continue on a second row, if the height allows it.
 */
export function setCode(
  lines: readonly string[],
  { width, height }: Pick<Box, 'width' | 'height'>
): CodeSetting {
  const sizeFor = (letters: number) => width / (letters * LETTER);
  const whole = lines.map((line) => brokenLine(line, Infinity)!);
  const longest = longestOf(whole.flat());
  let best: CodeSetting = { size: Math.min(LARGEST, sizeFor(longest)), lines: whole };

  if (best.size >= COMFORTABLE) return best;

  for (let most = longest - 1; sizeFor(most) <= LARGEST_BROKEN; most--) {
    const broken = lines.map((line) => brokenLine(line, most));
    const size = sizeFor(most);

    if (!broken.every((rows) => rows !== undefined)) break;

    if (broken.flat().length * size * ROW > height) break;

    best = { size, lines: broken };
  }

  return best;
}
