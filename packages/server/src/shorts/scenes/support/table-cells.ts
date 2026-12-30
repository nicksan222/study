import { columns, inset, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { body, heading, sameSize, widthOf } from './same-size.ts';
import type { Type, Wanted } from './same-size.ts';

/** The texts of one line of a table, one for each column. */
type Line = readonly string[];

/** From this length on, a word is too wide for a third of the frame. */
const LONG_WORD = 10;

/** What a column of short words still takes, at the size words are measured in. */
const LEAST_WIDE = 200;

/** The size words are measured in, to compare how wide they are. */
const MEASURED_SIZE = 100;

/** Room for any word, to measure it in. */
const UNBOUNDED: Box = { x: 0, y: 0, width: 10_000, height: 1000 };

const wordsOf = (texts: readonly string[]) => texts.flatMap((text) => text.split(/\s+/));

const columnOf = (lines: readonly Line[], column: number) => lines.map((line) => line[column]!);

/** How wide the longest word of each column of a table is, next to the others. */
function widestWords(stage: Stage, names: Line, lines: readonly Line[]): number[] {
  const widest = (texts: readonly string[], type: Type) =>
    Math.max(...wordsOf(texts).map((word) => widthOf(stage, [word, UNBOUNDED], type)));

  return names.map((name, column) =>
    Math.max(
      LEAST_WIDE,
      widest([name], heading(stage, MEASURED_SIZE)),
      widest(columnOf(lines, column), body(stage, MEASURED_SIZE))
    )
  );
}

/** Columns side by side, each as wide next to the others as `wanted` says. */
function fittedColumns(area: Box, wanted: readonly number[], gap: number): Box[] {
  const room = area.width - gap * (wanted.length - 1);
  const unit = room / wanted.reduce((sum, width) => sum + width, 0);
  let left = area.x - area.width / 2;

  return wanted.map((share) => {
    const width = share * unit;
    const column = { ...area, x: left + width / 2, width };

    left += width + gap;

    return column;
  });
}

/**
 * How the lines of a table are divided into cells. Three columns are too narrow for long words, so
 * then the first cell of a line sits above the other two.
 */
export function cellsOf(
  stage: Stage,
  names: Line,
  lines: readonly Line[]
): (line: Box) => readonly Box[] {
  const longestWord = Math.max(...wordsOf([...names, ...lines.flat()]).map((word) => word.length));
  const stacked = names.length === 3 && longestWord > LONG_WORD;
  const wanted = widestWords(stage, names, lines);

  return (line) => {
    const inside = inset(line, 20, 10);

    if (!stacked) return fittedColumns(inside, wanted, 28);

    const [above, below] = split(inside, 0.42, { gap: 4 });

    return [above, ...columns(below, 2, { gap: 20 })];
  };
}

/** The largest size at which the texts of every column fit that column. */
export function commonSize(
  stage: Stage,
  lines: readonly Line[],
  cells: readonly Box[],
  wanted: Wanted
): number {
  const sizes = cells.map((cell, column) => sameSize(stage, columnOf(lines, column), cell, wanted));

  return Math.min(...sizes);
}

export function writeCells(
  stage: Stage,
  texts: Line,
  cells: readonly Box[],
  look: Wanted & { readonly on: string }
): void {
  for (const [column, text] of texts.entries())
    stage.words(text, cells[column]!, { ...look, align: 'left' });
}
