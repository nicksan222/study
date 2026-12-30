import { z } from 'zod';

import { columns, inset, rows } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { at } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { lightOn, spotlight } from './attention.ts';
import { defineScene, spokenList, title } from './define-scene.ts';
import { between } from './room.ts';
import { sameSize } from './same-size.ts';
import { cellsOf, commonSize, writeCells } from './table-cells.ts';

/** A faint line between two rows of a surface. */
export const divider = (stage: Stage, { x, width }: Box, y: number, fill: string) =>
  stage.line([at(x - width / 2, y), at(x + width / 2, y)], 1, `${stage.on(fill)}59`, 4);

/** Surfaces reach a little out of the area, since what is written on them keeps off their edges. */
const SURFACE_WIDTH = AREA.width + 32;

interface Side {
  /** What is compared. */
  readonly name: string;
  readonly column: Box;
  readonly fill: string;
}

/** Where a column and a row cross. */
const cellOf = (column: Box, { y, height }: Box): Box => ({ ...column, y, height });

/** Two coloured columns, each with the name of what is compared at its top. */
function drawSides(stage: Stage, sides: readonly Side[], header: Box): void {
  const { family } = stage.style.display;
  const rooms = sides.map(({ column }) => inset(cellOf(column, header), 25, 15));
  const names = sides.map(({ name }) => name);
  const size = sameSize(stage, names, rooms[0]!, { size: 110, family });

  for (const [index, { name, column, fill }] of sides.entries()) {
    stage.surface(column, fill);
    stage.words(name, rooms[index]!, { size, family, align: 'center', on: fill });
  }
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
      const headerHeight = 170;
      const tallestRow = 480;
      const height = headerHeight + Math.min(780, points.length * tallestRow);
      const [top, bottom] = [AREA.y - height / 2, AREA.y + height / 2];
      const [first, second] = columns(between(top, bottom, SURFACE_WIDTH), 2, { gap: 20 });
      const sides = [
        { name: left, column: first!, fill: stage.tint(0) },
        { name: right, column: second!, fill: stage.tint(1) }
      ];

      drawSides(stage, sides, between(top, top + headerHeight));

      const lines = rows(between(top + headerHeight, bottom), points.length, {
        gap: 0,
        tallest: tallestRow
      });
      const texts = points.flatMap((point) => [point.left, point.right]);
      const wordsIn = (cell: Box) => inset(cell, 20, 12);
      const size = sameSize(stage, texts, wordsIn(cellOf(first!, lines[0]!)), { size: 110 });

      for (const [index, point] of points.entries()) {
        const line = lines[index]!;

        stage.reveal(index, points.length, line, () => {
          for (const [side, { column, fill }] of sides.entries()) {
            const cell = cellOf(column, line);
            const words = wordsIn(cell);

            spotlight(stage, index, points.length, cell, lightOn(stage, fill));
            divider(stage, words, line.y - line.height / 2, fill);
            stage.words(side === 0 ? point.left : point.right, words, {
              size,
              align: 'center',
              on: fill
            });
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
      const room = { ...stage.title(heading, 160), width: SURFACE_WIDTH };
      const lineCount = lines.length + 1;
      const table = { ...room, height: Math.min(room.height, lineCount * 260) };
      const [head, ...places] = rows(table, lineCount, { gap: 0 });
      const texts = lines.map(({ cells }) => cells);
      const cellsIn = cellsOf(stage, names, texts);
      const { family } = stage.style.display;
      const { sheet } = stage.style;
      const fill = stage.tint(0);

      stage.surface(table);
      stage.surface(head!, fill, true);
      writeCells(stage, names, cellsIn(head!), {
        size: commonSize(stage, [names], cellsIn(head!), { size: 72, family }),
        family,
        on: fill
      });

      const size = commonSize(stage, texts, cellsIn(places[0]!), { size: 80 });

      for (const [index, line] of texts.entries()) {
        const place = places[index]!;

        stage.reveal(index, lines.length, place, () => {
          spotlight(stage, index, lines.length, place, fill);

          if (index > 0) divider(stage, inset(place, 20, 0), place.y - place.height / 2, sheet);

          writeCells(stage, line, cellsIn(place), { size, on: sheet });
        });
      }
    }
  })
};
