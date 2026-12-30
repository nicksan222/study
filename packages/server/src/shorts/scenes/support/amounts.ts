import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import { rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { settle, spell } from '../../drawing/support/motion.ts';
import { compact, counted, percentage } from '../../drawing/support/numbers.ts';
import { around, at, oval, rectangle, slice } from '../../drawing/support/outline.ts';
import { AREA, BOTTOM, TOP } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { rippling } from './attention.ts';
import { defineScene, title } from './define-scene.ts';
import { drawAxis, labelLine, linePoints, shadeUnder } from './line-plot.ts';
import { entrySizes, writeEntry } from './name-and-number.ts';
import { between } from './room.ts';
import { faint } from './waiting.ts';

const percentField = z.number().min(0).max(100).describe('A percentage.');

/** How many of a hundred dots are lit: none only for nothing, and all only for the whole. */
const dotsFor = (percent: number) =>
  percent === 0 || percent === 100 ? percent : Math.min(99, Math.max(1, Math.round(percent)));

const proportionsSchema = z.array(z.looseObject({ percent: z.number().min(0).max(1) })).min(2);

/** Parts of one, such as 0.25 and 0.75, are the same shares written in another way. */
function proportionsAsPercentages(written: unknown) {
  const { data: shares = [] } = proportionsSchema.safeParse(written);
  const sum = shares.reduce((total, { percent }) => total + percent, 0);

  return Math.abs(sum - 1) > 0.02
    ? {}
    : {
        shares: shares.map((share) => ({
          ...share,
          percent: Math.round(share.percent * 1000) / 10
        }))
      };
}

/** One part of a chart, such as a bar or a slice. */
interface Part {
  readonly index: number;
  readonly count: number;
  /** How much of the whole, or of the largest part, it is, from 0 to 1. */
  readonly share: number;
}

/** Fills a track from the left as far as the share goes. The largest amount stands out. */
function drawBar(stage: Stage, track: Box, { index, count, share }: Part): void {
  const corner = Math.min(stage.style.corner, track.height / 2);
  const grown = stage.progress(index, count, 0.8);
  const reached = share * track.width * grown;

  faint(stage, rectangle(track, corner));

  if (reached <= 0) return;

  // Wide enough to be seen, however little it stands for.
  const width = Math.max(14, reached);
  const bar = { ...track, x: track.x - track.width / 2 + width / 2, width };
  const fill = share === 1 ? stage.ground.accent : stage.tint(0);

  stage.shape(rectangle(bar, corner), { fill, solid: true });
  runAlongBar(stage, bar, { progress: grown, colour: stage.on(fill), seed: index });
}

/** A dot running from one end of a bar to the other, or glowing in one too short to run along. */
function runAlongBar(
  stage: Stage,
  bar: Box,
  { progress, ...dot }: { progress: number; colour: string; seed: number }
): void {
  const half = bar.width / 2;
  const clearOfEnd = Math.min(half, bar.height / 2);
  const start = at(bar.x - half + clearOfEnd, bar.y);
  const end = at(bar.x + half - clearOfEnd, bar.y);

  stage.travel([start, end], progress, {
    ...dot,
    radius: Math.min(12, clearOfEnd * 0.4),
    seconds: 2.6
  });
}

/** A hundred dots in a square, of which the first `lit` are coloured, from the bottom row up. */
function drawHundredDots(stage: Stage, square: Box, lit: number): void {
  const radius = 24;
  const spacing = (square.width - 2 * radius) / 9;
  // Rows and columns count from 0 to 9, so the middle of the square is between 4 and 5.
  const middle = 4.5;

  for (let index = 0; index < 100; index++) {
    const column = index % 10;
    const row = Math.floor(index / 10);
    const place = at(square.x + (column - middle) * spacing, square.y + (middle - row) * spacing);
    const dot = oval(place.x, place.y, radius);

    rippling(stage, place, (column + row) * 0.09, 0.16, () => {
      if (index < lit) stage.shape(dot, { fill: stage.ground.accent, solid: true });
      else faint(stage, dot);
    });
  }
}

/** The slice of a ring that starts at `from`, in turns. The slices move out a little one by one. */
function drawSlice(
  stage: Stage,
  ring: Box,
  { index, count, share, from }: Part & { from: number }
): void {
  const arrived = stage.progress(index, count, 0.7);
  const grown = share * arrived;

  if (grown <= 0.001) return;

  const radius = Math.min(ring.height / 2, 270);
  const hole = radius * 0.48;
  const turnLength = 1.4;
  const movedOut = spell(stage.moment.time - index * turnLength, {
    every: count * turnLength,
    share: 1 / count
  });
  const outwards = around(at(0, 0), 10 * arrived * movedOut, from + share / 2);

  apart(stage.canvas, () => {
    stage.canvas.translate(outwards.x, outwards.y);
    stage.shape(slice(ring, radius, from, from + grown, hole), {
      fill: stage.tint(index),
      solid: true
    });
  });
}

/** The square that shows which colour in a chart stands for an entry. */
function drawSwatch(stage: Stage, place: Box, fill: string): void {
  const side = Math.min(52, place.height);
  const swatch = { ...place, width: side, height: side };

  stage.shape(rectangle(swatch, stage.style.corner / 2), { fill, solid: true });
}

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
    draw(stage: Stage, { title: titleText, unit, bars }) {
      const room = stage.title(titleText, 190);
      const [unitLine, chart] = split(room, unit ? 0.08 : 0, { gap: unit ? 14 : 0 });
      // The more bars there are, the lower their rows, and the more of a row its words need.
      const wordsShare = 0.5 + bars.length * 0.045;
      const places = rows(chart, bars.length, { gap: 18, tallest: 340 }).map((row) =>
        split(row, wordsShare, { gap: 6 })
      );
      const entries = bars.map(({ name, value }) => ({
        name,
        number: compact(value, stage.language)
      }));
      const sizes = entrySizes(stage, places[0]![0], entries);
      const most = Math.max(...bars.map(({ value }) => value)) || 1;
      const count = bars.length;

      if (unit)
        stage.words(unit, unitLine, {
          size: Math.min(48, sizes.nameSize),
          align: stage.style.align
        });

      for (const [index, { value }] of bars.entries()) {
        const [line, track] = places[index]!;

        drawBar(stage, track, { index, count, share: value / most });
        stage.reveal(index, count, line, () => writeEntry(stage, line, entries[index]!, sizes));
      }
    }
  }),

  percentage: defineScene({
    use: 'to show a share of a whole.',
    fields: { percent: percentField, what: shown(56, 'What the share is of.') },
    draw(stage: Stage, { percent, what }) {
      const square = between(TOP, TOP + AREA.width);
      const number = between(BOTTOM - 293, BOTTOM - 143);
      const caption = between(BOTTOM - 130, BOTTOM);
      const counting = settle(stage.moment.time / 1.4);
      const label = percentage(percent, stage.language);
      const { align } = stage.style;

      drawHundredDots(stage, square, Math.round(dotsFor(percent) * counting));
      stage.words(counted(label, counting), number, {
        size: 150,
        leading: 1,
        align,
        family: stage.style.display.family,
        settles: label
      });
      stage.words(what, caption, { size: 90, align, sits: 'top' });
    }
  }),

  shares: defineScene({
    use: 'to show how a whole is divided.',
    fields: {
      title,
      shares: z
        .array(z.object({ name: shown(20, 'The part.'), percent: percentField }))
        .min(2)
        .max(5)
        .describe('The parts.')
    },
    mend: ({ shares }) => proportionsAsPercentages(shares),
    check: {
      rule: 'The percentages add up to 100.',
      breaks: ({ shares }) => {
        const sum = shares.reduce((total, { percent }) => total + percent, 0);

        return Math.abs(sum - 100) > 2 ? ['shares'] : undefined;
      }
    },
    draw(stage: Stage, { title: titleText, shares }) {
      const room = stage.title(titleText, 160);
      const count = shares.length;
      // The more parts there are, the more of the room their list needs.
      const [ring, key] = split(room, 0.64 - count * 0.043, { gap: 44 });
      const lines = rows(key, count, { gap: 4, tallest: 120 });
      const places = lines.map((line) => split(line, 0.09, { gap: 22, side: 'across' }));
      const entries = shares.map(({ name, percent }) => ({
        name,
        number: percentage(percent, stage.language)
      }));
      const sizes = entrySizes(stage, places[0]![1], entries);
      let from = 0;

      for (const [index, { percent }] of shares.entries()) {
        const [swatch, words] = places[index]!;
        const share = percent / 100;

        drawSlice(stage, ring, { index, count, share, from });
        stage.reveal(index, count, lines[index]!, () => {
          drawSwatch(stage, swatch, stage.tint(index));
          writeEntry(stage, words, entries[index]!, sizes);
        });
        from += share;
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
      note: shown(56, 'What the line shows.').optional()
    },
    draw(stage: Stage, { title: titleText, points, note }) {
      const room = stage.title(titleText, 180);
      const [chart, words] = split(room, note ? 0.78 : 1, { gap: note ? 24 : 0 });
      const axisHeight = 90;
      const [plot, axis] = split(chart, 1 - axisHeight / chart.height);
      const values = points.map(({ value }) => value);
      const line = linePoints(plot, values);
      const drawn = settle(stage.moment.time / Math.max(1.2, stage.moment.duration * 0.5));

      drawAxis(stage, axis, [points[0]!.label, points.at(-1)!.label]);
      shadeUnder(stage, line, plot.y + plot.height / 2, drawn);
      stage.line(line, drawn, stage.ground.accent, 14);
      stage.travel(line, drawn, { radius: 11, seconds: 3.2 });
      labelLine(stage, line, values, drawn);

      if (note) stage.words(note, words, { size: 56, align: stage.style.align });
    }
  })
};
