import { inset, rows } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { around, at, polygon, rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, title, wholeList } from './define-scene.ts';
import { LEFT, RIGHT } from './room.ts';
import { sameSize } from './same-size.ts';
import { waiting } from './waiting.ts';

/** The stages stand on the two sides of a ring that runs down its right side and up its left. */
export const cycle = defineScene({
  use: 'to show a process that starts again once it ends.',
  fields: {
    title,
    stages: wholeList({ name: shown(24, 'The stage.') }, 'The stages, in order.', 3, 5)
  },
  list: {
    field: 'stages',
    most: 5,
    whole: true,
    read: ({ name }) => [name]
  },
  draw(stage: Stage, { title: heading, stages }) {
    const ring = ringOf(stage.title(heading, 150), stages.length);
    const names = stages.map(({ name }) => name);
    const size = sameSize(stage, names, wordsIn(ring[0]!), { size: 96 });

    drawWays(stage, ring);

    for (const [index, name] of names.entries()) {
      const box = ring[index]!;
      const fill = stage.tint(stage.current(index, names.length) ? 1 : 0);
      const outline = rectangle(box, stage.style.corner ? 58 : 0);

      waiting(stage, index, names.length, outline);
      stage.reveal(index, names.length, box, () => {
        stage.shape(outline, { fill, solid: true });
        stage.words(name, wordsIn(box), { size, align: 'center', on: fill });
      });
    }
  }
});

const wordsIn = (box: Box) => inset(box, 24, 10);

/** Narrower than the area, so that the ring still runs past a stage on the other side. */
const STAGE_WIDTH = 444;

/**
 * Where the stages go, in their order: one to a row, with the rows on the left and on the right in
 * turn. The first is at the top left, the next ones go down the right and the last ones up the left.
 */
function ringOf(room: Box, count: number): Box[] {
  const places = rows(room, count, { gap: 26, tallest: 220 }).map((row) => ({
    ...row,
    width: STAGE_WIDTH
  }));
  const left = places
    .filter((_, index) => index % 2 === 0)
    .map((place) => ({ ...place, x: LEFT + STAGE_WIDTH / 2 }));
  const right = places
    .filter((_, index) => index % 2 === 1)
    .map((place) => ({ ...place, x: RIGHT - STAGE_WIDTH / 2 }));

  return [left[0]!, ...right, ...left.slice(1).toReversed()];
}

/** The arrows from every stage to the next, and from the last back to the first. */
function drawWays(stage: Stage, ring: readonly Box[]): void {
  for (const [index, from] of ring.entries()) {
    const to = ring[(index + 1) % ring.length]!;
    const drawn = stage.progress(index, ring.length, 0.8);
    const { way, pointing } = wayTo(from, to);

    stage.line(way, drawn, stage.ground.accent, 12);
    stage.travel(way, drawn, { radius: 12, seconds: 2.8, seed: index });

    if (drawn > 0.9) drawArrowhead(stage, way.at(-1)!, pointing);
  }
}

/** Directions in turns, clockwise from the top. */
const DOWN = 0.5;

const LEFTWARDS = 0.75;

const UP = 1;

/** How far an arrowhead reaches from its middle. */
const HEAD = 26;

/** How far round from the tip of an arrowhead its two back corners are, in turns. */
const BARB_TURN = 0.36;

/** How far inside the area the upright parts of the ring run. */
const RING_INSET = 64;

/** The way from one stage to the next, up to the middle of its arrowhead, and where that points. */
function wayTo(from: Box, to: Box): { way: Point[]; pointing: number } {
  const goesDown = to.y > from.y;
  const x = goesDown ? RIGHT - RING_INSET : LEFT + RING_INSET;
  const corner = at(x, from.y);

  // A way down that has to end on the left turns there, and enters the stage from its right.
  if (goesDown && to.x < AREA.x) {
    const rightSide = to.x + to.width / 2;

    return { way: [corner, at(x, to.y), at(rightSide + HEAD, to.y)], pointing: LEFTWARDS };
  }

  const reach = to.height / 2 + HEAD;
  const end = at(x, goesDown ? to.y - reach : to.y + reach);

  return { way: [at(from.x, from.y), corner, end], pointing: goesDown ? DOWN : UP };
}

function drawArrowhead(stage: Stage, middle: Point, pointing: number): void {
  const tip = around(middle, HEAD, pointing);
  const barbs = [
    around(middle, HEAD, pointing + BARB_TURN),
    around(middle, HEAD, pointing - BARB_TURN)
  ];

  stage.shape(polygon([tip, ...barbs]), { fill: stage.ground.accent, solid: true });
}
