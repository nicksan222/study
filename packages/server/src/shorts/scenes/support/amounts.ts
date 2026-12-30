import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import { rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { settle, spell } from '../../drawing/support/motion.ts';
import { compact, counted, percentage } from '../../drawing/support/numbers.ts';
import { around, oval, polygon, rectangle, slice } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { rippling } from './attention.ts';
import { defineScene, title } from './define-scene.ts';
import { drawAxis, labelLine, plotted } from './line-plot.ts';
import { sameSize } from './same-size.ts';
import { faint } from './waiting.ts';

const percent = z.number().min(0).max(100).describe('A percentage.');

/** How many of a hundred dots stand for a share: none only for nothing, and all only for the whole. */
const dotsFor = (share: number) =>
  share % 100 === 0 ? share : Math.min(99, Math.max(1, Math.round(share)));

/** Where a name and its number go on a line. */
const besideNumber = (line: Box) => split(line, 0.7, { gap: 20, side: 'across' });

function nameAndNumber(
  stage: Stage,
  line: Box,
  [name, number]: readonly [string, string],
  { nameSize, numberSize }: { nameSize: number; numberSize: number }
): void {
  const [left, right] = besideNumber(line);

  stage.words(name, left, { size: nameSize, align: 'left' });
  stage.words(number, right, {
    size: numberSize,
    align: 'right',
    family: stage.style.display.family
  });
}

/** The sizes at which all names and all numbers of a list of lines fit. */
function lineSizes(stage: Stage, line: Box, names: readonly string[], numbers: readonly string[]) {
  const [left, right] = besideNumber(line);
  const { family } = stage.style.display;

  return {
    nameSize: sameSize(stage, names, left, { size: 96 }),
    numberSize: sameSize(stage, numbers, right, { size: 92, family })
  };
}

/** A dot running through a bar to its end, or glowing in one too short to run through. */
function flowing(stage: Stage, bar: Box, progress: number, fill: string, seed: number): void {
  const half = bar.width / 2;
  const end = Math.min(half, bar.height / 2);

  stage.travel(
    [
      { x: bar.x - half + end, y: bar.y },
      { x: bar.x + half - end, y: bar.y }
    ],
    progress,
    { colour: stage.on(fill), radius: Math.min(12, end * 0.4), seconds: 2.6, seed }
  );
}

/** From 0 to 1 and back for one of `count` things after the other. */
const inTurn = (stage: Stage, index: number, count: number) =>
  spell(stage.moment.time - index * 1.4, { every: count * 1.4, share: 1 / count });

export const amounts = {
  bars: defineScene({
    use: 'to compare amounts.',
    fields: {
      title,
      unit: shown(20, 'What the numbers count.').optional(),
      bars: z
        .array(
          z.object({
            name: shown(18, 'What is measured.'),
            value: z.number().min(0).describe('How much of it.')
          })
        )
        .min(2)
        .max(5)
        .describe('What to compare.')
    },
    draw(stage: Stage, { title: heading, unit, bars }) {
      const room = stage.title(heading, 190);
      const [head, body] = split(room, unit ? 0.08 : 0, { gap: unit ? 14 : 0 });
      const places = rows(body, bars.length, { gap: 18, tallest: 340 }).map((place) =>
        split(place, 0.5 + bars.length * 0.045, { gap: 6 })
      );
      const most = Math.max(...bars.map(({ value }) => value)) || 1;
      const numbers = bars.map(({ value }) => compact(value, stage.language));
      const sizes = lineSizes(
        stage,
        places[0]![0],
        bars.map(({ name }) => name),
        numbers
      );

      if (unit)
        stage.words(unit, head, { size: Math.min(48, sizes.nameSize), align: stage.style.align });

      for (const [index, { name, value }] of bars.entries()) {
        const [line, track] = places[index]!;
        const corner = Math.min(stage.style.corner, track.height / 2);
        const grown = stage.progress(index, bars.length, 0.8);
        const width = (value / most) * track.width * grown;
        const fill = value === most ? stage.ground.accent : stage.tint(0);

        faint(stage, rectangle(track, corner));

        if (width > 0) {
          const shownWidth = Math.max(14, width);
          const x = track.x - track.width / 2 + shownWidth / 2;
          const bar = { ...track, x, width: shownWidth };

          stage.shape(rectangle(bar, corner), { fill, solid: true });
          flowing(stage, bar, grown, fill, index);
        }

        stage.reveal(index, bars.length, line, () =>
          nameAndNumber(stage, line, [name, numbers[index]!], sizes)
        );
      }
    }
  }),

  percentage: defineScene({
    use: 'to show a share of a whole.',
    fields: { percent, what: shown(56, 'What the share is of.') },
    draw(stage: Stage, { percent: share, what }) {
      const passed = settle(stage.moment.time / 1.4);
      const lit = Math.round(dotsFor(share) * passed);
      const label = percentage(share, stage.language);
      const [radius, pitch] = [24, (616 - 2 * 24) / 9];

      for (let index = 0; index < 100; index++) {
        const [column, row] = [index % 10, 9 - Math.floor(index / 10)];
        const at = { x: 360 + (column - 4.5) * pitch, y: 408 + (row - 4.5) * pitch };
        const dot = oval(at.x, at.y, radius);

        rippling(stage, at, (column + 9 - row) * 0.09, 0.16, () => {
          if (index < lit) stage.shape(dot, { fill: stage.ground.accent, solid: true });
          else faint(stage, dot);
        });
      }

      stage.words(
        counted(label, passed),
        { x: 360, y: 832, width: 616, height: 150 },
        {
          size: 150,
          leading: 1,
          align: stage.style.align,
          family: stage.style.display.family,
          settles: label
        }
      );
      stage.words(
        what,
        { x: 360, y: 985, width: 616, height: 130 },
        { size: 90, align: stage.style.align, sits: 'top' }
      );
    }
  }),

  shares: defineScene({
    use: 'to show how a whole is divided.',
    fields: {
      title,
      shares: z
        .array(z.object({ name: shown(20, 'The part.'), percent }))
        .min(2)
        .max(5)
        .describe('The parts.')
    },
    check: {
      rule: 'The percentages add up to 100.',
      breaks: ({ shares }) => {
        const sum = shares.reduce((passed, { percent: share }) => passed + share, 0);

        return Math.abs(sum - 100) > 2 ? ['shares'] : undefined;
      }
    },
    draw(stage: Stage, { title: heading, shares }) {
      const room = stage.title(heading, 160);
      const [upper, lower] = split(room, 0.64 - shares.length * 0.043, { gap: 44 });
      const radius = Math.min(upper.height / 2, 270);
      const places = rows(lower, shares.length, { gap: 4, tallest: 120 });
      const keys = places.map((place) => split(place, 0.09, { gap: 22, side: 'across' }));
      const numbers = shares.map(({ percent: share }) => percentage(share, stage.language));
      const sizes = lineSizes(
        stage,
        keys[0]![1],
        shares.map(({ name }) => name),
        numbers
      );
      let turn = 0;

      for (const [index, { name, percent: share }] of shares.entries()) {
        const fill = stage.tint(index);
        const [sign, line] = keys[index]!;
        const arrived = stage.progress(index, shares.length, 0.7);
        const grown = (share / 100) * arrived;

        if (grown > 0.001)
          apart(stage.canvas, () => {
            const out = around(
              { x: 0, y: 0 },
              10 * arrived * inTurn(stage, index, shares.length),
              turn + share / 200
            );

            stage.canvas.translate(out.x, out.y);
            stage.shape(slice(upper, radius, turn, turn + grown, radius * 0.48), {
              fill,
              solid: true
            });
          });

        turn += share / 100;
        stage.reveal(index, shares.length, places[index]!, () => {
          const width = Math.min(52, sign.height);

          stage.shape(rectangle({ ...sign, width, height: width }, stage.style.corner / 2), {
            fill,
            solid: true
          });
          nameAndNumber(stage, line, [name, numbers[index]!], sizes);
        });
      }
    }
  }),

  line_chart: defineScene({
    use: 'to show how an amount changes over time.',
    fields: {
      title,
      points: z
        .array(
          z.object({
            label: shown(10, 'The date or step.'),
            value: z.number().describe('The amount then.')
          })
        )
        .min(3)
        .max(12)
        .describe('The amounts, earliest first.'),
      note: shown(60, 'What the line shows.').optional()
    },
    draw(stage: Stage, { title: heading, points, note }) {
      const room = stage.title(heading, 180);
      const [chart, words] = split(room, note ? 0.78 : 1, { gap: note ? 24 : 0 });
      const [plot, axis] = split(chart, 1 - 90 / chart.height);
      const values = points.map(({ value }) => value);
      const at = plotted(plot, values);
      const floor = plot.y + plot.height / 2;
      const drawn = settle(stage.moment.time / Math.max(1.2, stage.moment.duration * 0.5));

      drawAxis(stage, axis, [points[0]!.label, points.at(-1)!.label]);
      stage.canvas.save();
      stage.canvas.beginPath();
      stage.canvas.rect(0, 0, at[0]!.x + (at.at(-1)!.x - at[0]!.x) * drawn, floor);
      stage.canvas.clip();
      faint(stage, polygon([{ x: at[0]!.x, y: floor }, ...at, { x: at.at(-1)!.x, y: floor }]));
      stage.canvas.restore();
      stage.line(at, drawn, stage.ground.accent, 14);
      stage.travel(at, drawn, { radius: 11, seconds: 3.2 });
      labelLine(stage, at, values, drawn);

      if (note) stage.words(note, words, { size: 56, align: stage.style.align });
    }
  })
};
