import { apart } from '../../drawing/support/canvas.ts';
import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { during, pulse } from '../../drawing/support/motion.ts';
import { at, oval, polygon } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import { AREA, BOTTOM, LEFT, RIGHT, TOP } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { beside, hasSymbol, illustrated } from './arranging.ts';
import { lightOn, spotlight, swelling } from './attention.ts';
import { withoutLeft } from './box-parts.ts';
import { defineScene, spokenList, symbol, title } from './define-scene.ts';
import { between, drawFloor } from './room.ts';
import { heading, measure, sameSize } from './same-size.ts';

export const explaining = {
  definition: defineScene({
    use: 'to say what a term means.',
    fields: {
      term: shown(28, 'The term.'),
      meaning: shown(96, 'What it means, in plain words.'),
      symbol
    },
    draw(stage: Stage, { term, meaning, symbol: drawing }) {
      const drawn = hasSymbol(drawing);
      const [head, body] = split(AREA, drawn ? 0.23 : headShare(stage, meaning), { gap: 44 });
      const top = body.y - body.height / 2;
      const heightAboveDrawing = 370;
      const column = withoutLeft(body, RULE_ROOM);
      const room = drawn
        ? { ...column, y: top + heightAboveDrawing / 2, height: heightAboveDrawing }
        : column;

      stage.display(term, head, { size: 170, sits: 'bottom', align: 'left' });

      const { height } = stage.words(meaning, room, {
        size: drawn ? 84 : LARGEST_MEANING,
        align: 'left',
        sits: 'top'
      });
      const rule = [at(LEFT + 8, top), at(LEFT + 8, top + height)];
      const ruled = during(stage.moment.time, 0.3, 0.6);

      stage.line(rule, ruled, stage.ground.accent, 12);
      stage.travel(rule, ruled, { radius: 10, seconds: 3 });

      const drawingTop = top + height + 36;
      const size = Math.min(440, BOTTOM - drawingTop);

      stage.symbol(
        drawing,
        { x: AREA.x, y: (drawingTop + BOTTOM) / 2, size },
        { shade: stage.tint(1) }
      );
    }
  }),

  steps: defineScene({
    use: 'to walk through things that happen in order: a method, a process, instructions.',
    fields: { title, steps: spokenList({ text: shown(48, 'The step.') }, 'The steps, in order.') },
    list: {
      field: 'steps',
      most: 4,
      read: ({ text }) => [text]
    },
    draw(stage: Stage, { title: titleText, steps }) {
      const count = steps.length;
      const places = rows(stage.title(titleText, 180), count, { gap: 22, tallest: 330 });
      const { height } = places[0]!;
      const badgeSize = Math.min(132, height * 0.7);
      const badgeLeft = LEFT + 4;
      const badgeX = badgeLeft + badgeSize / 2;
      const wordsLeft = badgeLeft + badgeSize + 28;
      const room = {
        x: (wordsLeft + RIGHT) / 2,
        width: RIGHT - wordsLeft,
        height: height - 16
      };
      const size = sameSize(
        stage,
        steps.map((step) => step.text),
        room,
        { size: 96 }
      );

      joinInTurn(
        stage,
        places.map(({ y }) => at(badgeX, y))
      );

      for (const [index, step] of steps.entries()) {
        const box = places[index]!;
        const middle = at(badgeX, box.y);
        const number = String(stage.moment.first + index + 1);
        const fill = stage.tint(stage.current(index, count) ? 1 : 0);

        swelling(stage, index, count, middle, () => stage.badge(number, middle, fill, badgeSize));
        stage.reveal(index, count, box, () =>
          stage.words(step.text, { ...room, y: box.y }, { size, align: 'left' })
        );
      }
    }
  }),

  cause_effect: defineScene({
    use: 'to show that one thing makes another happen.',
    fields: {
      cause: shown(48, 'What happens first.'),
      effect: shown(48, 'What it leads to.'),
      cause_symbol: symbol,
      effect_symbol: symbol
    },
    draw(stage: Stage, { cause, effect, cause_symbol, effect_symbol }) {
      const causeEnd = 404;
      const causeRoom = between(TOP, causeEnd);
      const effectRoom = between(600, BOTTOM);
      const fill = stage.tint(0);

      stage.reveal(0, 2, causeRoom, () =>
        illustrated(stage, causeRoom, cause, {
          drawing: cause_symbol,
          size: cause_symbol ? 72 : 110
        })
      );
      drawPush(stage, causeEnd + 16);
      stage.reveal(1, 2, effectRoom, () => {
        stage.surface(effectRoom, fill);
        illustrated(stage, inset(effectRoom, 34, 28), effect, {
          drawing: effect_symbol,
          size: 110,
          on: fill
        });
      });
    }
  }),

  before_after: defineScene({
    use: 'to show how something changed.',
    fields: {
      event: shown(28, 'What changed it, such as "The 1789 revolution".'),
      before: shown(52, 'How it was.'),
      after: shown(52, 'How it is now.')
    },
    draw(stage: Stage, { event, before, after }) {
      const fill = stage.tint(0);
      const beforeRoom = between(TOP, 390);
      const afterRoom = between(590, BOTTOM);
      // The floor that `after` is written on rises when the narrator gets to it.
      const floorTop = 570 - 90 * stage.progress(1, 2, 0.3);

      stage.words(before, beforeRoom, { ...heading(stage, 130), align: 'left' });
      drawFloor(stage, fill, floorTop, 80);
      stage.card(
        event,
        { ...AREA, y: floorTop, height: 156 },
        { size: 72, align: 'center', fill: stage.tint(1) }
      );
      stage.reveal(1, 2, afterRoom, () =>
        stage.display(after, afterRoom, { on: fill, align: 'left', size: 140 })
      );
    }
  }),

  parts: defineScene({
    use: 'to name the parts something is made of.',
    fields: {
      whole: shown(28, 'The whole thing.'),
      parts: spokenList({ name: shown(22, 'The part.'), symbol }, 'Its parts.')
    },
    list: {
      field: 'parts',
      most: 4,
      read: ({ name }) => [name]
    },
    draw(stage: Stage, { whole, parts }) {
      const places = rows(stage.title(whole, 160), parts.length, { gap: 22, tallest: 400 });
      const inside = (place: Box) => inset(place, 24, 14);
      const size = sameSize(
        stage,
        parts.map(({ name }) => name),
        beside(inside(places[0]!)).written,
        { size: 110 }
      );

      for (const [index, { name, symbol: drawing }] of parts.entries()) {
        const place = places[index]!;
        const fill = stage.tint(index % 3);

        stage.surface(place, fill);
        spotlight(stage, index, parts.length, place, lightOn(stage, fill));
        stage.reveal(index, parts.length, place, () =>
          illustrated(stage, inside(place), name, { drawing, size, on: fill })
        );
      }
    }
  }),

  analogy: defineScene({
    use: 'to explain something unfamiliar through something everyone knows.',
    fields: {
      unfamiliar: shown(22, 'The thing to understand.'),
      familiar: shown(22, 'The everyday thing it is like.'),
      why: shown(80, 'What they have in common.'),
      unfamiliar_symbol: symbol,
      familiar_symbol: symbol
    },
    draw(stage: Stage, { unfamiliar, familiar, why, unfamiliar_symbol, familiar_symbol }) {
      const [upper, lower] = [between(112, 312), between(414, 614)];
      const whyRoom = between(660, BOTTOM);
      // The sign stands between the two drawings when there are two, or else in the middle.
      const bothDrawn = hasSymbol(unfamiliar_symbol) && hasSymbol(familiar_symbol);
      const signX = bothDrawn ? LEFT + upper.height / 2 : AREA.x;
      const size = sameSize(
        stage,
        [unfamiliar, familiar],
        { width: upper.width - upper.height - 2 * NAME_MARGIN, height: upper.height },
        heading(stage, 120)
      );

      stage.reveal(0, 3, upper, () =>
        drawLikened(stage, upper, {
          name: unfamiliar,
          drawing: unfamiliar_symbol,
          fill: stage.tint(0),
          size
        })
      );
      drawEqualsSign(stage, at(signX, (upper.y + lower.y) / 2));
      stage.reveal(1, 3, lower, () =>
        drawLikened(stage, lower, {
          name: familiar,
          drawing: familiar_symbol,
          fill: stage.tint(1),
          size
        })
      );
      stage.reveal(2, 3, whyRoom, () => stage.display(why, whyRoom, { size: 110 }));
    }
  })
};

/** The room a meaning leaves on its left for the rule beside it. */
const RULE_ROOM = 38;

/** The size of a meaning that has no drawing under it. */
const LARGEST_MEANING = 96;

/** How far down the term of a definition without a drawing goes: the shorter its meaning, the further. */
function headShare(stage: Stage, meaning: string): number {
  const { height } = measure(
    stage,
    meaning,
    { width: AREA.width - RULE_ROOM, height: AREA.height * 0.7 },
    { size: LARGEST_MEANING }
  );

  return Math.max(0.24, 0.5 - height / AREA.height / 2);
}

/** Draws a line to each place from the one before it, as the narrator gets there. */
function joinInTurn(stage: Stage, places: readonly Point[]): void {
  for (const [index, place] of places.entries()) {
    const before = places[index - 1];

    if (before)
      stage.line([before, place], stage.progress(index, places.length), stage.ground.accent, 10);
  }
}

/** An arrow that grows down from the cause, then draws back and pushes at the effect again. */
function drawPush(stage: Stage, top: number): void {
  const grown = stage.progress(1, 2, 0.5);
  const shoulder = top + 80 * grown;
  const tip = top + 168 * grown;
  const [shaftLeft, shaftRight] = [AREA.x - 80, AREA.x + 80];
  const [headLeft, headRight] = [AREA.x - 160, AREA.x + 160];
  const arrow = polygon([
    at(shaftLeft, top),
    at(shaftRight, top),
    at(shaftRight, shoulder),
    at(headRight, shoulder),
    at(AREA.x, tip),
    at(headLeft, shoulder),
    at(shaftLeft, shoulder)
  ]);

  apart(stage.canvas, () => {
    stage.canvas.translate(0, -10 * grown * pulse(stage.moment.time, { every: 1.4 }));
    // Before it grows it is flat, and in some styles its outline would show as a line across.
    stage.shape(arrow, { fill: grown ? stage.ground.accent : 'transparent', solid: true });
  });
}

/** How far the names in an analogy are kept clear of the discs and of the edge of the frame. */
const NAME_MARGIN = 20;

interface SideOfAnalogy {
  readonly name: string;
  readonly drawing?: string | undefined;
  readonly fill: string;
  /** How large the name is. */
  readonly size: number;
}

/** One side of an analogy: a disc with its drawing beside its name, or the name on a block. */
function drawLikened(stage: Stage, row: Box, { name, drawing, fill, size }: SideOfAnalogy): void {
  const type = heading(stage, size);

  if (!hasSymbol(drawing)) {
    stage.card(name, row, { ...type, fill, align: 'center' });

    return;
  }

  const [disc, label] = split(row, row.height / row.width, { side: 'across' });

  stage.shape(oval(disc.x, disc.y, row.height / 2), { fill, solid: true });
  stage.symbol(
    drawing,
    { x: disc.x, y: disc.y, size: row.height * 0.62 },
    { line: stage.on(fill), shade: stage.style.sheet }
  );
  stage.words(name, inset(label, NAME_MARGIN, 0), { ...type, align: 'left' });
}

function drawEqualsSign(stage: Stage, { x, y }: Point): void {
  const width = 90;
  const [left, right] = [x - width / 2, x + width / 2];

  stage.idle('rock', { x, y, width, height: 34 }, () => {
    for (const bar of [y - 11, y + 11])
      stage.line([at(left, bar), at(right, bar)], stage.progress(1, 3), stage.ground.accent, 12);
  });
}
