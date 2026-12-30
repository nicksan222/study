import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { setText } from '../../drawing/support/lettering.ts';
import { pulse, settle, spell } from '../../drawing/support/motion.ts';
import { around, oval, polygon, rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { swelling } from './attention.ts';
import { defineScene, spokenList, title, wholeList } from './define-scene.ts';
import { between, BOTTOM, measure, TOP } from './room.ts';
import { sameSize } from './same-size.ts';
import { waiting } from './waiting.ts';

/**
 * Where the stages of a cycle go: one to a row, down the right side of the ring and up its left.
 * Rows take turns between the sides, so each stage is wide and the ring still runs past it.
 */
function ringOf(room: Box, count: number): Box[] {
  const places = rows(room, count, { gap: 26, tallest: 220 }).map((row, index) => ({
    ...row,
    x: index % 2 ? 446 : 274,
    width: 444
  }));

  return [
    places[0]!,
    ...places.filter((_, index) => index % 2),
    ...places.filter((_, index) => index && index % 2 === 0).toReversed()
  ];
}

const HEAD = 26;

/** The way from one stage of a ring to the next, up to its arrowhead, and where that points. */
function wayTo(from: Box, to: Box): { way: Point[]; turn: number } {
  const down = to.y > from.y;
  const x = down ? 604 : 116;
  const corner = { x, y: from.y };

  // The last way down ends at the left side of the ring, which is entered from its right.
  if (down && to.x < 360)
    return {
      way: [corner, { x, y: to.y }, { x: to.x + to.width / 2 + HEAD, y: to.y }],
      turn: 0.5
    };

  const end = to.y + (down ? -1 : 1) * (to.height / 2 + HEAD);

  return { way: [{ x: from.x, y: from.y }, corner, { x, y: end }], turn: down ? 0.25 : 0.75 };
}

/** A pointed end, for the way something runs. `turn` 0 points to the right, 0.25 down. */
function arrowhead(stage: Stage, at: Point, turn: number): void {
  stage.shape(
    polygon([
      around(at, HEAD, turn + 0.25),
      around(at, HEAD, turn + 0.25 + 0.36),
      around(at, HEAD, turn + 0.25 - 0.36)
    ]),
    { fill: stage.ground.accent, solid: true }
  );
}

export const diagrams = {
  cycle: defineScene({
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
      const count = stages.length;
      const ring = ringOf(stage.title(heading, 150), count);
      const size = sameSize(
        stage,
        stages.map(({ name }) => name),
        inset(ring[0]!, 24, 10),
        { size: 96 }
      );

      for (const [index, from] of ring.entries()) {
        const drawn = stage.progress(index, count, 0.8);
        const { way, turn } = wayTo(from, ring[(index + 1) % count]!);

        stage.line(way, drawn, stage.ground.accent, 12);
        stage.travel(way, drawn, { radius: 12, seconds: 2.8, seed: index });

        if (drawn > 0.9) arrowhead(stage, way.at(-1)!, turn);
      }

      for (const [index, { name }] of stages.entries()) {
        const box = ring[index]!;
        const fill = stage.tint(stage.current(index, count) ? 1 : 0);
        const outline = rectangle(box, stage.style.corner ? 58 : 0);

        waiting(stage, index, count, outline);
        stage.reveal(index, count, box, () => {
          stage.shape(outline, { fill, solid: true });
          stage.words(name, inset(box, 24, 10), { size, align: 'center', on: fill });
        });
      }
    }
  }),

  decision: defineScene({
    use: 'to show how a condition decides what follows: if this, then that.',
    fields: {
      question: shown(52, 'What to ask.'),
      options: z
        .array(
          z.object({ answer: shown(18, 'An answer.'), result: shown(42, 'What follows from it.') })
        )
        .min(2)
        .max(3)
        .describe('What can be answered.')
    },
    draw(stage: Stage, { question, options }) {
      const asked = between(TOP, 300);
      const places = rows({ x: 394, y: 689, width: 548, height: 722 }, options.length, {
        gap: 26,
        tallest: 320
      });
      const share = options.length > 2 ? 0.39 : 0.36;
      const size = sameSize(
        stage,
        options.map(({ result }) => result),
        inset(split(places[0]!, share)[1], 20, 8),
        { size: 68 }
      );
      const trunk = 76;
      let from = asked.y;

      for (const [index, { answer, result }] of options.entries()) {
        const box = places[index]!;
        const fill = stage.tint(index ? index + 1 : 0);
        const [label, text] = split(box, share);
        const edge = box.x - box.width / 2;
        const drawn = stage.progress(index, options.length, 0.4);
        const turn = [
          { x: trunk, y: label.y },
          { x: edge, y: label.y }
        ];

        stage.line([{ x: trunk, y: from }, ...turn], drawn, stage.ground.accent, 10);
        stage.travel([{ x: trunk, y: asked.y }, ...turn], drawn, {
          radius: 12,
          seconds: 3.2,
          seed: index
        });
        from = label.y;
        stage.reveal(index, options.length, box, () => {
          stage.surface(box);
          stage.surface(label, fill, true);
          stage.words(answer, inset(label, 24, 2), {
            size: 72,
            align: 'left',
            on: fill,
            family: stage.style.display.family
          });
          stage.words(result, inset(text, 20, 8), {
            size,
            align: 'left',
            on: stage.style.sheet
          });
        });
      }

      stage.surface(asked, stage.tint(1), true);
      stage.display(question, inset(asked, 30, 18), {
        size: 104,
        align: 'center',
        on: stage.tint(1)
      });
    }
  }),

  spectrum: defineScene({
    use: 'to place things along a scale between two extremes.',
    fields: {
      left: shown(18, 'One extreme.'),
      right: shown(18, 'The other extreme.'),
      marks: z
        .array(
          z.object({
            name: shown(24, 'What is placed.'),
            at: z
              .number()
              .min(0)
              .max(100)
              .describe('Its place, 0 at the left end, 100 at the right.')
          })
        )
        .min(1)
        .max(4)
        .describe('The things, from left to right.')
    },
    draw(stage: Stage, { left, right, marks }) {
      // A single thing stands above the scale, which then moves down to leave no empty half.
      const alone = marks.length === 1;
      const band = { ...AREA, y: alone ? 755 : 575, height: alone ? 210 : 160 };
      const [top, bottom] = [band.y - band.height / 2, band.y + band.height / 2];
      const sorted = [...marks].sort((a, b) => a.at - b.at);
      const above = rows(between(alone ? 290 : TOP, top - 50), Math.ceil(marks.length / 2), {
        gap: 26,
        tallest: alone ? 310 : 230
      }).toReversed();
      const below = rows(between(bottom + 50, BOTTOM), Math.max(1, Math.floor(marks.length / 2)), {
        gap: 26,
        tallest: 230
      });
      const places = sorted.map(({ at }, index) => {
        const x = 100 + at * 5.2;
        const row = (index % 2 ? below : above)[Math.floor(index / 2)]!;

        return {
          x,
          edge: index % 2 ? bottom : top,
          box: { ...row, x: Math.min(488, Math.max(232, x)), width: 360 }
        };
      });

      const size = sameSize(
        stage,
        marks.map(({ name }) => name),
        inset(places.at(-1)!.box, 14, 10),
        { size: 100 }
      );

      // The far ones first, so that their stems run behind the near cards.
      for (const [index, { x, edge, box }] of places.entries()) {
        const drawn = stage.progress(index, marks.length);
        const stem = [
          { x, y: edge },
          { x, y: box.y }
        ];

        stage.line(stem, drawn, stage.ground.ink, 7);
        stage.travel(stem, drawn, { colour: stage.tint(index + 2), radius: 12, seed: index });
      }

      extremes(stage, band, left, right);

      for (const [index, { x, edge, box }] of places.entries()) {
        const fill = stage.tint(index + 2);

        stage.reveal(index, marks.length, box, () => {
          stage.surface(box, fill, true);
          stage.words(sorted[index]!.name, inset(box, 14, 10), {
            size,
            align: 'center',
            on: fill
          });
          swelling(
            stage,
            index,
            marks.length,
            { x, y: edge },
            () =>
              stage.shape(oval(x, edge, 18), {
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
  }),

  layers: defineScene({
    use: 'to show what rests on what: strata, levels of a system, a hierarchy.',
    fields: {
      title,
      layers: spokenList(
        { name: shown(20, 'The layer.'), note: shown(28, 'What it does.').optional() },
        'The layers, from the bottom one up.'
      )
    },
    list: {
      field: 'layers',
      most: 4,
      read: ({ name, note }) => [name, note]
    },
    draw(stage: Stage, { title: heading, layers }) {
      const places = rows(stage.title(heading, 160), layers.length, {
        gap: 10,
        tallest: 300
      }).toReversed();
      const slant = 52 / layers.length;
      const { family } = stage.style.display;
      const [upper, lower] = split(inset(places[0]!, 60, 6), 0.46);
      const size = sameSize(
        stage,
        layers.map(({ name }) => name),
        upper,
        { size: 90, family }
      );
      const small = sameSize(
        stage,
        layers.flatMap(({ note = [] }) => note),
        lower,
        { size: 64 }
      );

      // How far down a name and its note go, so that they sit in the middle of their layer together.
      const spare = (name: string, note: string) => {
        const above = upper.height - setText(stage.canvas, name, upper, { size, family }).height;

        return (lower.height - measure(stage, note, lower, { size: small }).height - above) / 2;
      };

      for (const [index, { name, note }] of layers.entries()) {
        const box = places[index]!;
        const fill = stage.tint(index);
        const [top, bottom] = [box.y - box.height / 2, box.y + box.height / 2];
        // Every layer goes on where the one below it ends, so together they have straight sides.
        const wide = box.width / 2 - index * slant;
        const outline = polygon([
          { x: box.x - wide + slant, y: top },
          { x: box.x + wide - slant, y: top },
          { x: box.x + wide, y: bottom },
          { x: box.x - wide, y: bottom }
        ]);

        waiting(stage, index, layers.length, outline);
        stage.reveal(index, layers.length, box, () => {
          pressed(stage, index, box, () => stage.shape(outline, { fill, solid: true }));

          const below = box.y - places[0]!.y + (note ? spare(name, note) : 0);

          stage.words(name, note ? { ...upper, y: upper.y + below } : inset(box, 60, 6), {
            size,
            sits: note ? 'bottom' : 'middle',
            align: 'center',
            on: fill,
            family
          });

          if (note)
            stage.words(
              note,
              { ...lower, y: lower.y + below },
              { size: small, sits: 'top', align: 'center', on: fill }
            );
        });
      }
    }
  }),

  venn: defineScene({
    use: 'to show what two things share and what only one of them has.',
    fields: {
      left: shown(18, 'One thing.'),
      right: shown(18, 'The other.'),
      only_left: shown(32, 'What only the first has.'),
      both: shown(32, 'What they share.'),
      only_right: shown(32, 'What only the second has.')
    },
    draw(stage: Stage, { left, right, only_left, both, only_right }) {
      const [across, down] = [308, 320];
      const sides = [
        { name: left, only: only_left, y: 420, away: -1, fill: stage.tint(0) },
        { name: right, only: only_right, y: 730, away: 1, fill: stage.tint(1) }
      ];
      const size = sameSize(
        stage,
        [only_left, both, only_right],
        { width: 400, height: 152 },
        { size: 90 }
      );

      // The two lean towards each other and back, and what they share grows with it.
      const closer = 8 * stage.awake * pulse(stage.moment.time, { every: 3.6 });

      for (const { y, away, fill } of sides)
        apart(stage.canvas, () => {
          stage.canvas.translate(0, -away * closer);
          stage.shape(oval(360, y, across, down), { fill, solid: true });
        });

      for (const [index, { name, only, away, fill }] of sides.entries()) {
        const text = { x: 360, y: 575 + away * 253, width: 480, height: 152 };

        stage.words(
          name,
          { x: 360, y: 575 + away * 380, width: 350, height: 88 },
          { size: 88, align: 'center', on: fill, family: stage.style.display.family }
        );
        stage.reveal(index, 3, text, () =>
          stage.words(only, text, { size, align: 'center', on: fill })
        );
      }

      const shared = { x: 360, y: 575, width: 400, height: 176 };
      const reach = across * Math.sqrt(1 - (155 / down) ** 2);
      const arc = (to: number) => `A${across} ${down} 0 0 1 ${to} ${shared.y}`;

      stage.reveal(2, 3, shared, () => {
        apart(stage.canvas, () => {
          stage.canvas.translate(0, shared.y);
          stage.canvas.scale(1, 1 + closer / (down - 155));
          stage.canvas.translate(0, -shared.y);
          stage.shape(`M${360 - reach} ${shared.y}${arc(360 + reach)}${arc(360 - reach)}Z`, {
            fill: stage.style.sheet,
            solid: true
          });
        });
        stage.words(both, shared, {
          size,
          align: 'center',
          on: stage.style.sheet
        });
      });
    }
  })
};

/** Lets the weight pass through a pile: each layer swells in turn, from the bottom one up. */
function pressed(stage: Stage, index: number, box: Box, draw: () => void): void {
  const swollen = stage.awake * spell(stage.moment.time - index * 0.4, { every: 3.6, share: 0.35 });

  apart(stage.canvas, () => {
    stage.zoom(box, 1 + 0.025 * swollen);
    draw();
  });
}

/** The scale itself: two arrows pointing away from each other, each with the name of its end. */
function extremes(stage: Stage, band: Box, left: string, right: string): void {
  const drawn = settle(stage.moment.time / 0.8);
  const half = band.width / 2;

  for (const [index, name] of [left, right].entries()) {
    const way = index ? 1 : -1;
    const fill = stage.tint(index);
    const at = (reach: number, side: number) => ({
      x: band.x + way * reach * half * drawn,
      y: band.y + (side * band.height) / 2
    });

    stage.shape(polygon([at(0, -1), at(0.8, -1), at(1, 0), at(0.8, 1), at(0, 1)]), {
      fill,
      solid: true
    });
    stage.words(
      name,
      { ...band, x: band.x + way * half * 0.45, width: half * 0.8, height: band.height - 44 },
      { size: 84, align: 'center', on: fill, family: stage.style.display.family }
    );
  }
}
