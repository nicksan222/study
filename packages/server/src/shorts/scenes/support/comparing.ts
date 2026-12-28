import { z } from 'zod';

import { settle } from '../../drawing/support/motion.ts';
import {
  around,
  columns,
  inset,
  oval,
  rectangle,
  rows,
  slice,
  split
} from '../../drawing/support/outline.ts';
import type { Box } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, spokenList, title } from './define-scene.ts';

const percent = z.number().min(0).max(100);

/** A number as short as a label needs it, such as 1.2M. */
const short = (value: number) =>
  Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);

/** A big numeral or formula that leads its scene. */
const large = (stage: Stage) => ({ family: stage.style.display.family, align: 'center' as const });

/**
 * Where each cell of a table goes. Three columns are too narrow for long words, so then the first
 * cell of a row sits above the other two.
 */
function cellPlaces(lines: readonly (readonly string[])[], places: readonly Box[]) {
  const words = lines.flat().flatMap((cell) => cell.split(/\s+/));
  const across = lines[0]!.length;
  const stacked = across === 3 && words.some((word) => word.length > 11);

  return (line: number, column: number): Box => {
    const place = inset(places[line]!, 18, 6);

    if (!stacked) return columns(place, across, 14)[column]!;

    const [upper, lower] = split(place, 0.42, 0);

    return column ? columns(lower, 2, 8)[column - 1]! : upper;
  };
}

export const comparing = {
  side_by_side: defineScene({
    use: 'to compare two things point by point, on as many points as there are.',
    fields: {
      left: shown(20, 'One thing.'),
      right: shown(20, 'The other.'),
      points: spokenList(
        {
          left: shown(40, 'What holds for the first.'),
          right: shown(40, 'What holds for the second.')
        },
        'The points of comparison.'
      ).min(1)
    },
    list: { field: 'points', most: 4 },
    draw(stage: Stage, { left, right, points }) {
      const [near, far] = [stage.tint(0), stage.tint(1)];
      const [first, second] = [
        { x: 194, y: 575, width: 324, height: 950 },
        { x: 526, y: 575, width: 324, height: 950 }
      ];
      const lines = rows({ x: 360, y: 645, width: 640, height: 780 }, points.length, 20, 240);

      stage.surface(first, near);
      stage.surface(second, far);

      for (const [name, box, fill] of [
        [left, first, near],
        [right, second, far]
      ] as const)
        stage.words(
          name,
          { ...box, y: 175, width: 290, height: 130 },
          { ...large(stage), size: 58, on: fill }
        );

      for (const [index, point] of points.entries()) {
        const { y, height } = lines[index]!;

        stage.reveal(index, points.length, { x: 360, y, width: 640, height }, () => {
          if (index)
            for (const box of [first, second])
              stage.line(
                [
                  { x: box.x - 60, y: y - height / 2 - 10 },
                  { x: box.x + 60, y: y - height / 2 - 10 }
                ],
                1,
                stage.on(near),
                4
              );

          stage.words(
            point.left,
            { ...first, y, width: 306, height },
            { size: 44, align: 'center', on: near }
          );
          stage.words(
            point.right,
            { ...second, y, width: 306, height },
            { size: 44, align: 'center', on: far }
          );
        });
      }
    }
  }),

  bars: defineScene({
    use: 'to compare amounts.',
    fields: {
      title,
      unit: shown(20, 'What the numbers count.').optional(),
      bars: z
        .array(z.object({ name: shown(18, 'What is measured.'), value: z.number().min(0) }))
        .min(2)
        .max(7)
    },
    draw(stage: Stage, { title: heading, unit, bars }) {
      const room = stage.title(heading, 190);
      const [head, body] = split(room, unit ? 0.07 : 0, 0);
      const places = rows(body, bars.length, 8, 150);
      const most = Math.max(...bars.map(({ value }) => value)) || 1;
      const leader = bars.findIndex(({ value }) => value === most);

      for (const [index, { name, value }] of bars.entries()) {
        const [label, bar] = split(places[index]!, 0.48, 2);
        const left = bar.x - bar.width / 2;
        const width = Math.max(16, (value / most) * 470 * stage.progress(index, bars.length, 0.8));

        stage.words(name, label, { size: 42, align: 'left', sits: 'bottom' });
        stage.shape(
          rectangle(
            { x: left + width / 2, y: bar.y, width, height: Math.min(76, bar.height) },
            Math.min(12, stage.style.corner)
          ),
          {
            fill: stage.tint(index === leader ? 1 : 0),
            solid: true
          }
        );
        stage.reveal(index, bars.length, bar, () =>
          stage.words(
            short(value),
            { x: left + width + 80, y: bar.y, width: 130, height: 70 },
            { ...large(stage), size: 48, align: 'left' }
          )
        );
      }

      if (unit) stage.words(unit, head, { size: 38, align: 'left' });
    }
  }),

  percentage: defineScene({
    use: 'to show a share of a whole.',
    fields: { percent, what: shown(70, 'What the share is of.') },
    draw(stage: Stage, { percent: share, what }) {
      const counted = settle(stage.moment.time / 1.4);
      const lit = Math.round(share * counted);
      const cell = 58;

      for (let index = 0; index < 100; index++) {
        const [column, row] = [index % 10, 9 - Math.floor(index / 10)];
        const at = { x: 360 + (column - 4.5) * cell, y: 385 + (row - 4.5) * cell };

        if (index < lit) stage.shape(oval(at.x, at.y, 24), { fill: stage.tint(1), solid: true });
        else {
          stage.canvas.fillStyle = `${stage.ground.ink}38`;
          stage.canvas.beginPath();
          stage.canvas.arc(at.x, at.y, 9, 0, Math.PI * 2);
          stage.canvas.fill();
        }
      }

      stage.words(
        `${Math.round(share * counted)}%`,
        { x: 190, y: 860, width: 270, height: 260 },
        { ...large(stage), size: 150, align: 'left' }
      );
      stage.words(what, { x: 500, y: 860, width: 330, height: 290 }, { size: 46, align: 'left' });
    }
  }),

  shares: defineScene({
    use: 'to show how a whole is divided.',
    fields: {
      title,
      shares: z
        .array(z.object({ name: shown(22, 'The part.'), percent }))
        .min(2)
        .max(5)
        .refine(
          (parts) => Math.abs(parts.reduce((sum, part) => sum + part.percent, 0) - 100) <= 2,
          {
            message: 'The percentages must add up to 100'
          }
        )
        .describe('The parts, with percentages that add up to 100.')
    },
    draw(stage: Stage, { title: heading, shares }) {
      const room = stage.title(heading, 160);
      const centre = { x: 360, y: room.y - room.height / 2 + 215 };
      const below = centre.y + 225;
      const keys = rows(
        { x: 360, y: (below + 1050) / 2, width: 560, height: 1050 - below },
        shares.length,
        8,
        88
      );
      let turn = 0;

      for (const [index, { name, percent: share }] of shares.entries()) {
        const fill = stage.tint(index);
        const angle = share / 100;
        const grown = stage.progress(index, shares.length, 0.7);
        const pulled = around(
          centre,
          stage.current(index, shares.length) ? 14 : 0,
          turn + angle / 2
        );

        if (grown > 0.02)
          stage.shape(slice(pulled, 195, turn, turn + angle * grown, 96), { fill, solid: true });

        turn += angle;
        stage.reveal(index, shares.length, keys[index]!, () => {
          const { y, height } = keys[index]!;

          stage.shape(oval(110, y, 24), { fill, solid: true });
          stage.words(name, { x: 325, y, width: 350, height }, { size: 44, align: 'left' });
          stage.words(
            `${short(share)}%`,
            { x: 575, y, width: 130, height },
            { ...large(stage), size: 50, align: 'right' }
          );
        });
      }
    }
  }),

  line_chart: defineScene({
    use: 'to show how an amount changes over time.',
    fields: {
      title,
      points: z
        .array(z.object({ label: shown(10, 'The date or step.'), value: z.number() }))
        .min(3)
        .max(12),
      note: shown(60, 'What the line shows.').optional()
    },
    draw(stage: Stage, { title: heading, points, note }) {
      const room = stage.title(heading, 180);
      const top = room.y - room.height / 2 + 90;
      const bottom = note ? 800 : 960;
      const values = points.map(({ value }) => value);
      const [least, most] = [Math.min(...values), Math.max(...values)];
      const at = points.map(({ value }, index) => ({
        x: 95 + (index / (points.length - 1)) * 530,
        y: bottom - 40 - ((value - least) / (most - least || 1)) * (bottom - 40 - top)
      }));
      const drawn = settle(stage.moment.time / Math.max(1.2, stage.moment.duration * 0.5));

      stage.line(
        [
          { x: 60, y: bottom },
          { x: 660, y: bottom }
        ],
        1,
        stage.ground.ink,
        6
      );
      stage.line(at, drawn, stage.ground.accent, 13);

      for (const index of [0, values.indexOf(most), points.length - 1]) {
        const point = at[index]!;

        if (drawn < index / (points.length - 1)) continue;

        stage.shape(oval(point.x, point.y, 17), { fill: stage.tint(1), solid: true });

        const x = Math.min(600, Math.max(120, point.x));

        stage.words(
          short(values[index]!),
          { x, y: point.y - 52, width: 150, height: 60 },
          { ...large(stage), size: 46 }
        );
      }

      for (const [index, side] of [
        [0, 'left'],
        [points.length - 1, 'right']
      ] as const)
        stage.words(
          points[index]!.label,
          { x: side === 'left' ? 180 : 540, y: bottom + 42, width: 240, height: 60 },
          { size: 38, align: side }
        );

      if (note)
        stage.words(
          note,
          { x: 360, y: 965, width: 616, height: 160 },
          { size: 48, align: stage.style.align }
        );
    }
  }),

  table: defineScene({
    use: 'to give facts in rows and columns, however many rows there are.',
    fields: {
      title,
      columns: z.array(shown(16, 'A column heading.')).min(2).max(3),
      rows: spokenList(
        { cells: z.array(shown(28, 'One cell.')).min(2).max(3).describe('One cell per column.') },
        'The rows.'
      )
    },
    list: { field: 'rows', most: 5 },
    draw(stage: Stage, { title: heading, columns: names, rows: lines }) {
      const room = { ...stage.title(heading, 160), width: 640 };
      const places = rows(room, lines.length + 1, 0, 140);
      const fill = stage.tint(0);
      const inside = cellPlaces([names, ...lines.map(({ cells }) => cells)], places);

      stage.surface({
        ...room,
        y: (places[0]!.y + places.at(-1)!.y) / 2,
        height: places[0]!.height * places.length
      });
      stage.surface(places[0]!, fill, true);

      for (const [column, name] of names.entries())
        stage.words(name, inside(0, column), {
          size: 38,
          align: 'left',
          on: fill,
          family: stage.style.display.family
        });

      for (const [index, { cells }] of lines.entries()) {
        const box = places[index + 1]!;

        stage.reveal(index, lines.length, box, () => {
          if (index)
            stage.line(
              [
                { x: 70, y: box.y - box.height / 2 },
                { x: 650, y: box.y - box.height / 2 }
              ],
              1,
              `${stage.on(stage.style.sheet)}40`,
              3
            );

          for (const [column, cell] of cells.slice(0, names.length).entries())
            stage.words(cell, inside(index + 1, column), {
              size: 38,
              align: 'left',
              on: stage.style.sheet
            });
        });
      }
    }
  }),

  formula: defineScene({
    use: 'to give a formula and say what each letter stands for.',
    fields: {
      formula: shown(28, 'The formula, in plain characters such as "F = m × a".'),
      parts: spokenList(
        { letter: shown(6, 'A letter in the formula.'), meaning: shown(40, 'What it stands for.') },
        'The letters.'
      ).min(1)
    },
    list: { field: 'parts', most: 4 },
    draw(stage: Stage, { formula, parts }) {
      const head = { x: 360, y: 260, width: 640, height: 300 };
      const places = rows({ x: 360, y: 745, width: 600, height: 600 }, parts.length, 18, 140);

      stage.surface(head, stage.tint(1));
      stage.words(formula, inset(head, 28, 20), { ...large(stage), size: 130, on: stage.tint(1) });

      for (const [index, { letter, meaning }] of parts.entries()) {
        const box = places[index]!;
        const [side, rest] = split(box, 0.28, 24, 'across');

        stage.reveal(index, parts.length, box, () => {
          stage.words(letter, side, { ...large(stage), size: 90, align: 'right' });
          stage.words(meaning, rest, { size: 48, align: 'left' });
        });
      }
    }
  }),

  worked_example: defineScene({
    use: 'to solve a problem step by step, with as many steps as it takes.',
    fields: {
      problem: shown(80, 'The problem.'),
      steps: spokenList(
        { work: shown(44, 'One line of working.') },
        'The working, line by line.'
      ).min(1),
      answer: shown(30, 'The answer.')
    },
    list: { field: 'steps', most: 4 },
    draw(stage: Stage, { problem, steps, answer }) {
      const { first, total } = stage.moment;
      const finished = first + steps.length === total;
      const places = rows(
        { x: 360, y: finished ? 575 : 660, width: 600, height: finished ? 440 : 640 },
        steps.length,
        14,
        130
      );
      const result = { x: 360, y: 940, width: 616, height: 200 };

      stage.words(
        problem,
        { x: 360, y: 215, width: 616, height: 220 },
        { size: 60, align: 'left' }
      );
      stage.line(
        [
          { x: 52, y: 342 },
          { x: 668, y: 342 }
        ],
        settle(stage.moment.time / 0.6),
        stage.ground.accent,
        8
      );

      for (const [index, { work }] of steps.entries())
        stage.reveal(index, steps.length, places[index]!, () =>
          stage.words(work, places[index]!, { ...large(stage), size: 60 })
        );

      const solved = stage.progress(steps.length - 1, steps.length, 1.6);

      if (finished && solved > 0.9)
        stage.card(answer, result, { ...large(stage), size: 92, fill: stage.tint(1) });
    }
  })
};
