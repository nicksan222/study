import { z } from 'zod';

import { inset, rows } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { settle } from '../../drawing/support/motion.ts';
import { at, oval, polygon } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { swelling } from './attention.ts';
import { defineScene } from './define-scene.ts';
import { between, BOTTOM, LEFT, RIGHT, TOP } from './room.ts';
import { heading, sameSize } from './same-size.ts';

/** A scale across the frame, with a card above or below it for each thing and a stem to its place. */
export const spectrum = defineScene({
  use: 'to place things along a scale between two extremes.',
  fields: {
    left: shown(18, 'One extreme.'),
    right: shown(18, 'The other extreme.'),
    marks: z
      .array(
        z.object({
          name: shown(24, 'What is placed.'),
          at: z.number().min(0).max(100).describe('Its place, 0 at the left end, 100 at the right.')
        })
      )
      .min(1)
      .max(4)
      .describe('The things, from left to right.')
  },
  draw(stage: Stage, { left, right, marks }) {
    // A single thing stands above the scale, which then moves down to leave no empty half.
    const scale = marks.length === 1 ? between(650, 860) : { ...AREA, height: 160 };
    const sorted = marks.toSorted((one, other) => one.at - other.at);
    const names = sorted.map(({ name }) => name);
    const places = placesAround(
      scale,
      sorted.map((mark) => mark.at)
    );
    // No card is smaller than the last one.
    const size = sameSize(stage, names, wordsIn(places.at(-1)!.card), { size: 100 });

    drawStems(stage, places);
    drawScale(stage, scale, left, right);

    for (const [index, { card, foot }] of places.entries()) {
      const fill = stage.tint(index + 2);

      stage.reveal(index, places.length, card, () => {
        stage.surface(card, fill, true);
        stage.words(names[index]!, wordsIn(card), { size, align: 'center', on: fill });
        swelling(
          stage,
          index,
          places.length,
          foot,
          () =>
            stage.shape(oval(foot.x, foot.y, 18), {
              fill,
              line: stage.ground.ink,
              solid: true,
              width: 6
            }),
          0.25
        );
      });
    }
  }
});

const wordsIn = (card: Box) => inset(card, 14, 10);

interface Place {
  readonly card: Box;
  /** Where its stem meets the edge of the scale. */
  readonly foot: Point;
}

const CARD_WIDTH = 360;

/** Places for things at these `percents`, above and below the scale in turn, the nearest first. */
function placesAround(scale: Box, percents: readonly number[]): Place[] {
  const [top, bottom] = [scale.y - scale.height / 2, scale.y + scale.height / 2];
  const [start, end] = [LEFT + 48, RIGHT - 48];
  const [upper, lower] = [between(TOP, top - 50), between(bottom + 50, BOTTOM)];
  const stacked = (room: Box, count: number) => rows(room, count, { gap: 26, tallest: 230 });
  const above =
    percents.length === 1
      ? [between(290, top - 50)]
      : stacked(upper, Math.ceil(percents.length / 2)).toReversed();
  const below = stacked(lower, Math.floor(percents.length / 2));

  return percents.map((percent, index) => {
    const isAbove = index % 2 === 0;
    const row = (isAbove ? above : below)[Math.floor(index / 2)]!;
    const x = start + percent * ((end - start) / 100);
    const cardX = Math.min(RIGHT - CARD_WIDTH / 2, Math.max(LEFT + CARD_WIDTH / 2, x));

    return {
      card: { ...row, x: cardX, width: CARD_WIDTH },
      foot: at(x, isAbove ? top : bottom)
    };
  });
}

/** All of them before any card, so that the stem of a far card runs behind a near one. */
function drawStems(stage: Stage, places: readonly Place[]): void {
  for (const [index, { card, foot }] of places.entries()) {
    const drawn = stage.progress(index, places.length);
    const stem = [foot, at(foot.x, card.y)];

    stage.line(stem, drawn, stage.ground.ink, 7);
    stage.travel(stem, drawn, { colour: stage.tint(index + 2), radius: 12, seed: index });
  }
}

/** The scale itself: two arrows that grow away from each other, each with the name of its end. */
function drawScale(stage: Stage, scale: Box, left: string, right: string): void {
  drawExtreme(stage, scale, { name: left, direction: -1, fill: stage.tint(0) });
  drawExtreme(stage, scale, { name: right, direction: 1, fill: stage.tint(1) });
}

/** One half of the scale, an arrow to the left (-1) or to the right (1). */
function drawExtreme(
  stage: Stage,
  scale: Box,
  { name, direction, fill }: { name: string; direction: -1 | 1; fill: string }
): void {
  const grown = settle(stage.moment.time / 0.8);
  const half = scale.width / 2;
  const [top, bottom] = [scale.y - scale.height / 2, scale.y + scale.height / 2];
  const shoulder = scale.x + direction * 0.8 * half * grown;
  const tip = scale.x + direction * half * grown;

  stage.shape(
    polygon([
      at(scale.x, top),
      at(shoulder, top),
      at(tip, scale.y),
      at(shoulder, bottom),
      at(scale.x, bottom)
    ]),
    { fill, solid: true }
  );
  stage.words(
    name,
    {
      x: scale.x + direction * half * 0.45,
      y: scale.y,
      width: half * 0.8,
      height: scale.height - 44
    },
    { ...heading(stage, 84), align: 'center', on: fill }
  );
}
