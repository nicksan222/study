import type { Box } from '../../drawing/support/layout.ts';

/** How wide a letter of the code lettering is, next to its height. */
export const LETTER_WIDTH = 0.605;

/** Tall enough to read at a glance, so that a line is not broken for even larger letters. */
const COMFORTABLE = 44;

/** Lines that are broken are set no larger than this. */
const LARGEST_BROKEN = 60;

/** Whole lines are set no larger than this. */
const LARGEST = 120;

/** How far apart the rows of a broken line are, next to the height of the letters. */
export const ROW_HEIGHT = 1.35;

/** How much further what continues a line is indented. */
const HANGING = 4;

export interface CodeRow {
  readonly text: string;
  /** How many letters it is indented by. */
  readonly indent: number;
}

interface CodeSetting {
  readonly size: number;
  /** The rows each line is broken into. */
  readonly lines: readonly (readonly CodeRow[])[];
}

/** A line in one row, without the spaces around it. */
function wholeRow(line: string): CodeRow {
  const text = line.trim();

  return { text, indent: text ? line.length - line.trimStart().length : 0 };
}

const lengthOf = (rows: readonly CodeRow[]) =>
  Math.max(1, ...rows.map(({ text, indent }) => indent + text.length));

/** A line in one row, or in two when it is longer than `most` letters; nothing if that is not enough. */
function brokenLine(line: string, most: number): readonly CodeRow[] | undefined {
  const whole = wholeRow(line);

  if (whole.indent + whole.text.length <= most) return [whole];

  // Outside as many brackets as possible, and then with the two rows as even as possible.
  const [best] = spacesIn(whole.text)
    .map(({ index, depth }) => {
      const rows = [
        { text: whole.text.slice(0, index), indent: whole.indent },
        { text: whole.text.slice(index + 1), indent: whole.indent + HANGING }
      ];

      return { rows, depth, length: lengthOf(rows) };
    })
    .filter(({ length }) => length <= most)
    .toSorted((one, other) => one.depth - other.depth || one.length - other.length);

  return best?.rows;
}

/** The spaces a line can be broken at, and how many brackets are open there. */
function spacesIn(text: string): { index: number; depth: number }[] {
  const spaces = [];
  let depth = 0;

  for (const { 0: letter, index } of text.matchAll(/[()[\]{} ]/g)) {
    if (letter === ' ') spaces.push({ index, depth });
    else if ('([{'.includes(letter)) depth++;
    else depth--;
  }

  return spaces;
}

/**
 * The largest letters for code in a room. Lines stay whole while they are comfortable to read that
 * way; else long ones continue on a second row, if the height allows it.
 */
export function typesetCode(
  lines: readonly string[],
  { width, height }: Pick<Box, 'width' | 'height'>
): CodeSetting {
  const sizeFor = (letters: number) => width / (letters * LETTER_WIDTH);
  const whole = lines.map(wholeRow);
  const longest = lengthOf(whole);
  let best: CodeSetting = {
    size: Math.min(LARGEST, sizeFor(longest)),
    lines: whole.map((row) => [row])
  };

  if (best.size >= COMFORTABLE) return best;

  // Every letter less in the longest row makes all of them larger, until the rows no longer fit.
  for (let most = longest - 1; sizeFor(most) <= LARGEST_BROKEN; most--) {
    const size = sizeFor(most);
    const broken = lines.map((line) => brokenLine(line, most));

    if (!broken.every((rows) => rows !== undefined)) break;

    if (broken.flat().length * size * ROW_HEIGHT > height) break;

    best = { size, lines: broken };
  }

  return best;
}
