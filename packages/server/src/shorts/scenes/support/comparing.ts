import { z } from 'zod';

import { columns, inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { lightOn, spotlight } from './attention.ts';
import { defineScene, spokenList, title } from './define-scene.ts';
import { body, heading, sameSize, widthOf } from './same-size.ts';
import type { Type, Wanted } from './same-size.ts';

/** A faint line between two rows of a surface. */
export const divider = (stage: Stage, { x, width }: Box, y: number, fill: string) =>
  stage.line(
    [
      { x: x - width / 2, y },
      { x: x + width / 2, y }
    ],
    1,
    `${stage.on(fill)}59`,
    4
  );

/** From this length on, a word is too wide for a third of the frame. */
const LONG_WORD = 10;

/** What a column of short words still takes, at the size words are measured in. */
const LEAST_WIDE = 200;

/** Room for any word, to measure it in. */
const UNBOUNDED: Box = { x: 0, y: 0, width: 10_000, height: 1000 };

const longestWord = (texts: readonly string[]) =>
  Math.max(...texts.flatMap((text) => text.split(/\s+/)).map((word) => word.length));

/** How wide the longest word of each column of a table is, next to the others. */
function widestWords(
  stage: Stage,
  names: readonly string[],
  lines: readonly (readonly string[])[]
) {
  const widest = (texts: readonly string[], type: Type) =>
    Math.max(
      ...texts
        .flatMap((text) => text.split(/\s+/))
        .map((word) => widthOf(stage, [word, UNBOUNDED], type))
    );

  return names.map((name, column) =>
    Math.max(
      LEAST_WIDE,
      widest([name], heading(stage, 100)),
      widest(
        lines.map((line) => line[column]!),
        body(stage, 100)
      )
    )
  );
}

/** Columns side by side, each as wide as its longest word asks for. */
function fittedColumns(area: Box, wanted: readonly number[], gap: number): Box[] {
  const unit =
    (area.width - gap * (wanted.length - 1)) / wanted.reduce((sum, width) => sum + width, 0);
  let left = area.x - area.width / 2;

  return wanted.map((share) => {
    const width = share * unit;
    const box = { ...area, x: left + width / 2, width };

    left += width + gap;

    return box;
  });
}

/**
 * Divides the lines of a table into cells. Three columns are too narrow for long words, so then the
 * first cell of a line sits above the other two.
 */
function cellsOf(stage: Stage, names: readonly string[], lines: readonly (readonly string[])[]) {
  const stacked = names.length === 3 && longestWord([...names, ...lines.flat()]) > LONG_WORD;
  const wanted = widestWords(stage, names, lines);

  return (line: Box): Box[] => {
    const place = inset(line, 20, 10);

    if (!stacked) return fittedColumns(place, wanted, 28);

    const [upper, lower] = split(place, 0.42, { gap: 4 });

    return [upper, ...columns(lower, 2, { gap: 20 })];
  };
}

/** The largest size at which the texts of every column fit that column. */
const commonSize = (
  stage: Stage,
  lines: readonly (readonly string[])[],
  places: readonly Box[],
  wanted: Wanted
) =>
  Math.min(
    ...places.map((place, column) =>
      sameSize(
        stage,
        lines.map((line) => line[column]!),
        place,
        wanted
      )
    )
  );

function drawCells(
  stage: Stage,
  texts: readonly string[],
  places: readonly Box[],
  look: Wanted & { readonly on: string }
): void {
  for (const [column, text] of texts.entries())
    stage.words(text, places[column]!, { ...look, align: 'left' });
}

export const comparing = {
  side_by_side: defineScene({
    use: 'to compare two things point by point, on as many points as there are.',
    fields: {
      left: shown(20, 'One thing.'),
      right: shown(20, 'The other.'),
      points: spokenList(
        {
          left: shown(28, 'What holds for the first.'),
          right: shown(28, 'What holds for the second.')
        },
        'The points of comparison.',
        1
      )
    },
    list: {
      field: 'points',
      most: 4,
      read: ({ left, right }) => [left, right]
    },
    draw(stage: Stage, { left, right, points }) {
      const header = 170;
      const height = header + Math.min(780, points.length * 480);
      const top = 575 - height / 2;
      const sides = columns({ x: 360, y: 575, width: 648, height }, 2, { gap: 20 });
      const family = stage.style.display.family;
      const name = { width: 264, height: header - 30 };
      const nameSize = sameSize(stage, [left, right], name, { size: 110, family });
      const body = { x: 360, y: 575 + header / 2, width: 648, height: height - header };
      const lines = rows(body, points.length, { gap: 0, tallest: 480 });
      const cell = { width: 274, height: lines[0]!.height - 24 };
      const texts = points.flatMap((point) => [point.left, point.right]);
      const size = sameSize(stage, texts, cell, { size: 110 });

      for (const [side, words] of [left, right].entries()) {
        const box = sides[side]!;
        const fill = stage.tint(side);

        stage.surface(box, fill);
        stage.words(
          words,
          { ...name, x: box.x, y: top + header / 2 },
          { size: nameSize, family, align: 'center', on: fill }
        );
      }

      for (const [index, point] of points.entries()) {
        const line = lines[index]!;

        stage.reveal(index, points.length, line, () => {
          for (const [side, words] of [point.left, point.right].entries()) {
            const box = { ...cell, x: sides[side]!.x, y: line.y };
            const fill = stage.tint(side);

            spotlight(
              stage,
              index,
              points.length,
              { ...sides[side]!, y: line.y, height: line.height },
              lightOn(stage, fill)
            );
            divider(stage, box, line.y - line.height / 2, fill);
            stage.words(words, box, { size, align: 'center', on: fill });
          }
        });
      }
    }
  }),

  table: defineScene({
    use: 'to give facts in rows and columns, however many rows there are.',
    fields: {
      title,
      columns: z.array(shown(14, 'A column heading.')).min(2).max(3).describe('The headings.'),
      rows: spokenList(
        { cells: z.array(shown(16, 'One cell.')).min(2).max(3).describe('One cell per column.') },
        'The rows.'
      )
    },
    check: {
      rule: 'Every row has as many cells as there are columns.',
      breaks: ({ columns: names, rows: lines }) => {
        const uneven = lines.findIndex(({ cells }) => cells.length !== names.length);

        return uneven < 0 ? undefined : ['rows', uneven, 'cells'];
      }
    },
    list: {
      field: 'rows',
      most: 4,
      read: ({ cells }) => cells
    },
    draw(stage: Stage, { title: heading, columns: names, rows: lines }) {
      const room = { ...stage.title(heading, 160), width: 648 };
      const height = Math.min(room.height, (lines.length + 1) * 260);
      const whole = { ...room, height };
      const [head, ...places] = rows(whole, lines.length + 1, { gap: 0 });
      const cells = lines.map((line) => line.cells);
      const inside = cellsOf(stage, names, cells);
      const family = stage.style.display.family;
      const fill = stage.tint(0);

      stage.surface(whole);
      stage.surface(head, fill, true);
      drawCells(stage, names, inside(head), {
        size: commonSize(stage, [names], inside(head), { size: 72, family }),
        family,
        on: fill
      });

      const size = commonSize(stage, cells, inside(places[0]!), { size: 80 });

      for (const [index, line] of cells.entries()) {
        const box = places[index]!;

        stage.reveal(index, lines.length, box, () => {
          spotlight(stage, index, lines.length, box, fill);

          if (index) divider(stage, inset(box, 20, 0), box.y - box.height / 2, stage.style.sheet);

          drawCells(stage, line, inside(box), { size, on: stage.style.sheet });
        });
      }
    }
  })
};
