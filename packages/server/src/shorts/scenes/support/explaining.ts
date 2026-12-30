import { apart } from '../../drawing/support/canvas.ts';
import { during, pulse } from '../../drawing/support/motion.ts';
import { inset, oval, polygon, rows, split } from '../../drawing/support/outline.ts';
import type { Box } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { findSymbol } from '../../drawing/support/symbols.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { beside, illustrated } from './arranging.ts';
import { lightOn, spotlight, swelling } from './attention.ts';
import { defineScene, spokenList, symbol, title } from './define-scene.ts';
import { ground, between, BOTTOM, measure } from './room.ts';
import { sameSize } from './same-size.ts';

/** One side of an analogy: a disc with its drawing beside its name, or the name on a block. */
function likened(
  stage: Stage,
  row: Box,
  { name, drawing, fill }: SideOfAnalogy,
  size: number
): void {
  const lettering = { size, family: stage.style.display.family };

  if (!pictured(drawing)) {
    stage.card(name, row, { ...lettering, fill, align: 'center' });

    return;
  }

  const [disc, label] = split(row, row.height / row.width, 0, 'across');

  stage.shape(oval(disc.x, disc.y, row.height / 2), { fill, solid: true });
  stage.symbol(
    drawing,
    { x: disc.x, y: disc.y, size: row.height * 0.62 },
    { line: stage.on(fill), shade: stage.style.sheet }
  );
  // The names are kept clear of the discs, and of the edge of the frame in every style.
  stage.words(name, inset(label, 20, 0), { ...lettering, align: 'left' });
}

const pictured = (drawing: string | undefined) =>
  drawing !== undefined && findSymbol(drawing) !== undefined;

interface SideOfAnalogy {
  readonly name: string;
  readonly drawing?: string | undefined;
  readonly fill: string;
}

/** How far down the term of a definition without a drawing goes: the shorter its meaning, the further. */
function headShare(stage: Stage, meaning: string): number {
  const { height } = measure(
    stage,
    meaning,
    { width: AREA.width - 38, height: AREA.height * 0.7 },
    { size: 96 }
  );

  return Math.max(0.24, 0.5 - height / AREA.height / 2);
}

export const explaining = {
  definition: defineScene({
    use: 'to say what a term means.',
    fields: {
      term: shown(28, 'The term.'),
      meaning: shown(96, 'What it means, in plain words.'),
      symbol
    },
    draw(stage: Stage, { term, meaning, symbol: drawing }) {
      const drawn = pictured(drawing);
      const [head, body] = split(AREA, drawn ? 0.23 : headShare(stage, meaning), 44);
      const room = { ...body, x: body.x + 19, width: body.width - 38 };
      const top = body.y - body.height / 2;

      stage.display(term, head, { size: 170, sits: 'bottom', align: 'left' });

      const { height } = stage.words(
        meaning,
        { ...room, y: drawn ? top + 185 : body.y, height: drawn ? 370 : body.height },
        { size: drawn ? 84 : 96, align: 'left', sits: 'top' }
      );

      const rule = [
        { x: 60, y: top },
        { x: 60, y: top + height }
      ];
      const drawnRule = during(stage.moment.time, 0.3, 0.6);

      stage.line(rule, drawnRule, stage.ground.accent, 12);
      stage.travel(rule, drawnRule, { radius: 10, seconds: 3 });

      const under = top + height + 36;
      const size = Math.min(440, BOTTOM - under);

      stage.symbol(drawing, { x: AREA.x, y: (under + BOTTOM) / 2, size }, { shade: stage.tint(1) });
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
    draw(stage: Stage, { title: heading, steps }) {
      const places = rows(stage.title(heading, 180), steps.length, 22, 330);
      const mark = Math.min(132, places[0]!.height * 0.7);
      const rail = 56 + mark / 2;
      const left = 56 + mark + 28;
      const room = { width: 668 - left, height: places[0]!.height - 16 };
      const size = sameSize(
        stage,
        steps.map(({ text }) => text),
        room,
        { size: 96 }
      );

      for (const [index, { y }] of places.entries())
        if (index)
          stage.line(
            [
              { x: rail, y: places[index - 1]!.y },
              { x: rail, y }
            ],
            stage.progress(index, steps.length),
            stage.ground.accent,
            10
          );

      for (const [index, { text }] of steps.entries()) {
        const box = places[index]!;
        const fill = stage.tint(stage.current(index, steps.length) ? 1 : 0);

        swelling(stage, index, steps.length, { x: rail, y: box.y }, () =>
          stage.badge(String(stage.moment.first + index + 1), { x: rail, y: box.y }, fill, mark)
        );
        stage.reveal(index, steps.length, box, () =>
          stage.words(text, { ...room, x: (left + 668) / 2, y: box.y }, { size, align: 'left' })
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
      const upper = between(100, 404);
      const lower = between(600, BOTTOM);
      const fill = stage.tint(0);
      const pushed = stage.progress(1, 2, 0.5);

      stage.reveal(0, 2, upper, () =>
        illustrated(stage, upper, cause, { drawing: cause_symbol, size: cause_symbol ? 72 : 110 })
      );
      apart(stage.canvas, () => {
        // It draws back and pushes at the effect again.
        stage.canvas.translate(0, -10 * pushed * pulse(stage.moment.time, 1.4));
        stage.shape(
          polygon([
            { x: 280, y: 420 },
            { x: 440, y: 420 },
            { x: 440, y: 420 + 80 * pushed },
            { x: 520, y: 420 + 80 * pushed },
            { x: 360, y: 420 + 168 * pushed },
            { x: 200, y: 420 + 80 * pushed },
            { x: 280, y: 420 + 80 * pushed }
          ]),
          { fill: pushed ? stage.ground.accent : 'transparent', solid: true }
        );
      });
      stage.reveal(1, 2, lower, () => {
        stage.surface(lower, fill);
        illustrated(stage, inset(lower, 34, 28), effect, {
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
      const edge = 570 - 90 * stage.progress(1, 2, 0.3);
      const room = between(590, BOTTOM);

      stage.words(before, between(100, 390), {
        size: 130,
        align: 'left',
        family: stage.style.display.family
      });
      ground(stage, fill, edge, 80);
      stage.card(
        event,
        { ...AREA, y: edge, height: 156 },
        { size: 72, align: 'center', fill: stage.tint(1) }
      );
      stage.reveal(1, 2, room, () =>
        stage.display(after, room, { on: fill, align: 'left', size: 140 })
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
      const lines = rows(stage.title(whole, 160), parts.length, 22, 400);
      const size = sameSize(
        stage,
        parts.map(({ name }) => name),
        beside(inset(lines[0]!, 24, 14)).written,
        { size: 110 }
      );

      for (const [index, { name, symbol: drawing }] of parts.entries()) {
        const row = lines[index]!;
        const fill = stage.tint(index % 3);

        stage.surface(row, fill);
        spotlight(stage, index, parts.length, row, lightOn(stage, fill));
        stage.reveal(index, parts.length, row, () =>
          illustrated(stage, inset(row, 24, 14), name, { drawing, size, on: fill })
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
      const room = between(660, BOTTOM);
      // The sign stands between the two drawings when there are two, or else in the middle.
      const both = pictured(unfamiliar_symbol) && pictured(familiar_symbol);
      const sign = both ? AREA.x - AREA.width / 2 + upper.height / 2 : AREA.x;
      const size = sameSize(
        stage,
        [unfamiliar, familiar],
        { width: upper.width - upper.height - 40, height: upper.height },
        { size: 120, family: stage.style.display.family }
      );

      stage.reveal(0, 3, upper, () =>
        likened(
          stage,
          upper,
          { name: unfamiliar, drawing: unfamiliar_symbol, fill: stage.tint(0) },
          size
        )
      );

      stage.idle('rock', { x: sign, y: 363, width: 90, height: 34 }, () => {
        for (const y of [352, 374])
          stage.line(
            [
              { x: sign - 45, y },
              { x: sign + 45, y }
            ],
            stage.progress(1, 3),
            stage.ground.accent,
            12
          );
      });

      stage.reveal(1, 3, lower, () =>
        likened(
          stage,
          lower,
          { name: familiar, drawing: familiar_symbol, fill: stage.tint(1) },
          size
        )
      );
      stage.reveal(2, 3, room, () => stage.display(why, room, { size: 110 }));
    }
  })
};
