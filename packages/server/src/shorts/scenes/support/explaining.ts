import { FRAME } from '../../drawing/support/canvas.ts';
import { during } from '../../drawing/support/motion.ts';
import { columns, inset, oval, polygon, rows, split } from '../../drawing/support/outline.ts';
import type { Box } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { findSymbol } from '../../drawing/support/symbols.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { beside, illustrated } from './arranging.ts';
import { defineScene, spokenList, symbol, title } from './define-scene.ts';
import { band, between, BOTTOM, measure } from './room.ts';
import { sameSize } from './same-size.ts';

/** One side of an analogy: a disc with its drawing beside its name, or the name on a block. */
function likened(
  stage: Stage,
  row: Box,
  { name, drawing, fill, mirrored }: SideOfAnalogy,
  size: number
): void {
  const lettering = { size, family: stage.style.display.family };

  if (!drawing || !findSymbol(drawing)) {
    stage.card(name, row, { ...lettering, fill, align: 'center' });

    return;
  }

  const parts = split(
    row,
    mirrored ? 1 - row.height / row.width : row.height / row.width,
    0,
    'across'
  );
  // The names are kept clear of the discs, and of the edge of the frame in every style.
  const [disc, label] = mirrored ? [parts[1], parts[0]] : parts;

  stage.shape(oval(disc.x, disc.y, row.height / 2), { fill, solid: true });
  stage.symbol(
    drawing,
    { x: disc.x, y: disc.y, size: row.height * 0.62 },
    { line: stage.on(fill), shade: stage.style.sheet }
  );
  stage.words(name, inset(label, 14, 0), { ...lettering, align: mirrored ? 'right' : 'left' });
}

interface SideOfAnalogy {
  readonly name: string;
  readonly drawing?: string | undefined;
  readonly fill: string;
  /** Drawn at the right, with the name at its left. */
  readonly mirrored: boolean;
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
      const drawn = drawing !== undefined && findSymbol(drawing) !== undefined;
      const [head, body] = split(AREA, drawn ? 0.23 : headShare(stage, meaning), 44);
      const room = { ...body, x: body.x + 19, width: body.width - 38 };
      const top = body.y - body.height / 2;

      stage.display(term, head, { size: 170, sits: 'bottom', align: 'left' });

      const { height } = stage.words(
        meaning,
        { ...room, y: drawn ? top + 170 : body.y, height: drawn ? 340 : body.height },
        { size: drawn ? 68 : 96, align: 'left', sits: 'top' }
      );

      stage.line(
        [
          { x: 60, y: top },
          { x: 60, y: top + height }
        ],
        during(stage.moment.time, 0.3, 0.6),
        stage.ground.accent,
        12
      );

      const under = top + height + 36;
      const size = Math.min(440, BOTTOM - under);

      stage.symbol(
        drawing,
        { x: 668 - size / 2, y: (under + BOTTOM) / 2, size },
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
    draw(stage: Stage, { title: heading, steps }) {
      const places = rows(stage.title(heading, 180), steps.length, 22, 290);
      const mark = Math.min(132, places[0]!.height * 0.7);
      const rail = 56 + mark / 2;
      const left = 56 + mark + 28;
      const room = { width: 668 - left, height: places[0]!.height - 16 };
      const size = sameSize(
        stage,
        steps.map(({ text }) => text),
        room,
        { size: 72 }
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

        stage.reveal(index, steps.length, box, () => {
          stage.badge(String(stage.moment.first + index + 1), { x: rail, y: box.y }, fill, mark);
          stage.words(text, { ...room, x: (left + 668) / 2, y: box.y }, { size, align: 'left' });
        });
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
        illustrated(stage, upper, cause, { drawing: cause_symbol, size: 92 })
      );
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
      const edge = 650 - 170 * stage.progress(1, 2, 0.8);
      const room = between(580, BOTTOM);

      stage.words(before, between(100, 390), {
        size: 96,
        align: 'left',
        family: stage.style.display.family
      });
      band(stage, fill, edge, FRAME.height + 60, 80);
      stage.card(
        event,
        { x: 360, y: edge, width: 570, height: 132 },
        { size: 54, align: 'center', fill: stage.tint(1) }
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
      most: 6,
      read: ({ name }) => [name]
    },
    draw(stage: Stage, { whole, parts }) {
      const across = parts.length > 2 ? 2 : 1;
      const lines = rows(stage.title(whole, 160), Math.ceil(parts.length / across), 22, 400);
      const cell = columns(lines[0]!, across, 22)[0]!;
      const size = sameSize(
        stage,
        parts.map(({ name }) => name),
        beside(inset(cell, 14, 14)).written,
        { size: across > 1 ? 60 : 84 }
      );

      for (const [index, { name, symbol: drawing }] of parts.entries()) {
        const line = Math.floor(index / across);
        const row = lines[line]!;
        const alone = index === parts.length - 1 && index % across === 0;
        const box = alone ? row : columns(row, across, 22)[index % across]!;
        const fill = stage.tint((line + (index % across)) % 3);

        stage.reveal(index, parts.length, box, () => {
          stage.surface(box, fill);
          illustrated(stage, inset(box, 14, 14), name, { drawing, size, on: fill });
        });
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
      const [upper, lower] = [
        { x: 330, y: 215, width: 556, height: 230 },
        { x: 390, y: 511, width: 556, height: 230 }
      ];
      const room = between(660, BOTTOM);
      const size = sameSize(
        stage,
        [unfamiliar, familiar],
        { width: upper.width - upper.height - 28, height: upper.height },
        { size: 84, family: stage.style.display.family }
      );

      stage.reveal(0, 3, upper, () =>
        likened(
          stage,
          upper,
          { name: unfamiliar, drawing: unfamiliar_symbol, fill: stage.tint(0), mirrored: false },
          size
        )
      );

      for (const y of [352, 374])
        stage.line(
          [
            { x: 315, y },
            { x: 405, y }
          ],
          stage.progress(1, 3),
          stage.ground.accent,
          12
        );

      stage.reveal(1, 3, lower, () =>
        likened(
          stage,
          lower,
          { name: familiar, drawing: familiar_symbol, fill: stage.tint(1), mirrored: true },
          size
        )
      );
      stage.reveal(2, 3, room, () => stage.display(why, room, { size: 92 }));
    }
  })
};
