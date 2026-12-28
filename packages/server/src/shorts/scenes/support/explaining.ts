import { z } from 'zod';

import { during, settle } from '../../drawing/support/motion.ts';
import {
  around,
  columns,
  inset,
  oval,
  polygon,
  rectangle,
  rows,
  split
} from '../../drawing/support/outline.ts';
import type { Box } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, spokenList, symbol, title } from './define-scene.ts';

/** A drawing beside words, or the words alone when no drawing matches. */
function illustrated(stage: Stage, box: Box, text: string, drawing?: string, fill?: string): void {
  const at = { x: box.x - box.width / 2 + 112, y: box.y, size: Math.min(168, box.height - 40) };
  const drawn = stage.symbol(drawing, at, {
    line: fill ? stage.on(fill) : stage.ground.ink,
    shade: stage.tint(1)
  });
  const [, beside] = split(box, 0.4, 0, 'across');

  stage.words(text, inset(drawn ? beside : box, drawn ? 10 : 34, 18), {
    size: 58,
    align: 'left',
    ...(fill && { on: fill })
  });
}

export const explaining = {
  definition: defineScene({
    use: 'to say what a term means.',
    fields: {
      term: shown(28, 'The term.'),
      meaning: shown(120, 'What it means, in plain words.'),
      symbol
    },
    draw(stage: Stage, { term, meaning, symbol: drawing }) {
      const drawn = stage.symbol(drawing, { x: 530, y: 830, size: 370 }, { shade: stage.tint(1) });
      const [head, body] = split(AREA, 0.3, 40);

      stage.display(term, head, { size: 150, sits: 'bottom', align: 'left' });
      stage.line(
        [
          { x: 56, y: 415 },
          { x: 56, y: 415 + (drawn ? 250 : 400) }
        ],
        during(stage.moment.time, 0.3, 0.6),
        stage.ground.accent,
        12
      );
      stage.words(
        meaning,
        { ...body, x: 390, y: drawn ? 540 : 615, width: 560, height: drawn ? 250 : 400 },
        { size: drawn ? 54 : 70, align: 'left' }
      );
    }
  }),

  steps: defineScene({
    use: 'to walk through things that happen in order: a method, a process, instructions.',
    fields: { title, steps: spokenList({ text: shown(70, 'The step.') }, 'The steps, in order.') },
    list: { field: 'steps', most: 4 },
    draw(stage: Stage, { title: heading, steps }) {
      const places = rows(stage.title(heading, 190), steps.length, 24, 190);
      const at = (box: Box, index: number) => ({ x: index % 2 ? 180 : 110, y: box.y });

      for (const index of steps.keys())
        if (index)
          stage.line(
            [at(places[index - 1]!, index - 1), at(places[index]!, index)],
            stage.progress(index, steps.length),
            stage.ground.accent,
            8
          );

      for (const [index, { text }] of steps.entries()) {
        const box = places[index]!;
        const mark = at(box, index);
        const fill = stage.tint(stage.current(index, steps.length) ? 1 : 0);

        stage.reveal(index, steps.length, box, () => {
          stage.badge(String(stage.moment.first + index + 1), mark, fill, 104);
          stage.words(
            text,
            { x: (mark.x + 78 + 668) / 2, y: box.y, width: 668 - mark.x - 78, height: box.height },
            { size: 50, align: 'left' }
          );
        });
      }
    }
  }),

  cause_effect: defineScene({
    use: 'to show that one thing makes another happen.',
    fields: {
      cause: shown(60, 'What happens first.'),
      effect: shown(60, 'What it leads to.'),
      cause_symbol: symbol,
      effect_symbol: symbol
    },
    draw(stage: Stage, { cause, effect, cause_symbol, effect_symbol }) {
      const upper = { x: 310, y: 265, width: 516, height: 300 };
      const lower = { x: 390, y: 865, width: 556, height: 350 };
      const pushed = stage.progress(1, 2, 0.5);

      stage.reveal(0, 2, upper, () => illustrated(stage, upper, cause, cause_symbol));
      stage.shape(
        polygon([
          { x: 270, y: 450 },
          { x: 450, y: 450 },
          { x: 450, y: 450 + 110 * pushed },
          { x: 520, y: 450 + 110 * pushed },
          { x: 360, y: 450 + 215 * pushed },
          { x: 200, y: 450 + 110 * pushed },
          { x: 270, y: 450 + 110 * pushed }
        ]),
        { fill: pushed ? stage.ground.accent : 'transparent', solid: true }
      );
      stage.reveal(1, 2, lower, () => {
        stage.surface(lower, stage.tint(0));
        illustrated(stage, lower, effect, effect_symbol, stage.tint(0));
      });
    }
  }),

  cycle: defineScene({
    use: 'to show a process that starts again once it ends.',
    fields: {
      title,
      stages: spokenList({ name: shown(24, 'The stage.') }, 'The stages, in order, 3 to 6.')
        .min(3)
        .max(6)
    },
    list: { field: 'stages', most: 6 },
    draw(stage: Stage, { title: heading, stages }) {
      const room = stage.title(heading, 160);
      const share = 1 / stages.length;
      const place = (turn: number) => {
        const { x, y } = around({ x: 0, y: 0 }, 1, turn);

        return { x: room.x + x * 178, y: room.y + y * Math.min(300, room.height / 2 - 80) };
      };

      for (const index of stages.keys()) {
        const drawn = stage.progress(index, stages.length, 0.8);
        const steps = Array.from({ length: 9 }, (_, step) => place((index + step / 8) * share));

        stage.line(steps, drawn, stage.ground.accent, 10);
      }

      for (const [index, { name }] of stages.entries()) {
        const at = place(index * share);
        const fill = stage.tint(stage.current(index, stages.length) ? 1 : 0);
        const box = { ...at, width: 330, height: 116 };

        stage.reveal(index, stages.length, box, () => {
          stage.shape(rectangle(box, stage.style.corner ? 58 : 0), { fill, solid: true });
          stage.words(name, inset(box, 14, 14), { size: 46, align: 'center', on: fill });
        });
      }
    }
  }),

  before_after: defineScene({
    use: 'to show how something changed.',
    fields: {
      event: shown(30, 'What changed it, such as "The 1789 revolution".'),
      before: shown(60, 'How it was.'),
      after: shown(60, 'How it is now.')
    },
    draw(stage: Stage, { event, before, after }) {
      const turned = stage.progress(1, 2, 0.8);
      const fill = stage.tint(0);
      const edge = 560 - 130 * turned;

      stage.words(
        before,
        { x: 360, y: 285, width: 600, height: 280 },
        { size: 78, align: 'left', family: stage.style.display.family }
      );
      stage.shape(
        polygon([
          { x: -30, y: edge + 60 },
          { x: 750, y: edge - 20 },
          { x: 750, y: 1310 },
          { x: -30, y: 1310 }
        ]),
        { fill, solid: true }
      );
      stage.card(
        event,
        { x: 400, y: edge + 30, width: 520, height: 110 },
        { size: 46, align: 'center', fill: stage.tint(1) }
      );
      stage.reveal(1, 2, { x: 360, y: 790, width: 600, height: 430 }, () =>
        stage.display(
          after,
          { x: 360, y: 790, width: 600, height: 430 },
          { on: fill, align: 'left' }
        )
      );
    }
  }),

  parts: defineScene({
    use: 'to name the parts something is made of.',
    fields: {
      whole: shown(28, 'The whole thing.'),
      parts: spokenList({ name: shown(28, 'The part.'), symbol }, 'Its parts.')
    },
    list: { field: 'parts', most: 6 },
    draw(stage: Stage, { whole, parts }) {
      const room = stage.title(whole, 170);
      const across = parts.length > 2 ? 2 : 1;
      const lines = Math.ceil(parts.length / across);

      for (const [index, { name, symbol: drawing }] of parts.entries()) {
        const row = rows(room, lines, 22, 380)[Math.floor(index / across)]!;
        const alone = index === parts.length - 1 && parts.length % across === 1;
        const box = alone ? row : columns(row, across, 22)[index % across]!;
        const fill = stage.tint((index + Math.floor(index / 2)) % 3);

        stage.reveal(index, parts.length, box, () => {
          const size = Math.min(150, box.height - 110);

          stage.surface(box, fill);

          const drawn = stage.symbol(
            drawing,
            { x: box.x, y: box.y - 40, size },
            { line: stage.on(fill), shade: stage.style.sheet }
          );
          const label = drawn
            ? { ...box, y: box.y + box.height / 2 - 52, height: 76 }
            : { ...box, height: box.height - 30 };

          stage.words(name, inset(label, 5, 0), { size: 44, align: 'center', on: fill });
        });
      }
    }
  }),

  analogy: defineScene({
    use: 'to explain something unfamiliar through something everyone knows.',
    fields: {
      unfamiliar: shown(28, 'The thing to understand.'),
      familiar: shown(28, 'The everyday thing it is like.'),
      why: shown(80, 'What they have in common.'),
      unfamiliar_symbol: symbol,
      familiar_symbol: symbol
    },
    draw(stage: Stage, { unfamiliar, familiar, why, unfamiliar_symbol, familiar_symbol }) {
      const sides = [
        { name: unfamiliar, drawing: unfamiliar_symbol, x: 192, y: 300, fill: stage.tint(0) },
        { name: familiar, drawing: familiar_symbol, x: 528, y: 440, fill: stage.tint(1) }
      ];

      for (const [index, { name, drawing, x, y, fill }] of sides.entries())
        stage.reveal(index, 3, { x, y, width: 320, height: 320 }, () => {
          stage.shape(oval(x, y, 158), { fill, solid: true });

          const drawn = stage.symbol(
            drawing,
            { x, y: y - 36, size: 150 },
            { line: stage.on(fill), shade: stage.style.sheet }
          );

          stage.words(
            name,
            { x, y: drawn ? y + 88 : y, width: drawn ? 230 : 292, height: drawn ? 76 : 200 },
            { size: drawn ? 40 : 56, align: 'center', on: fill }
          );
        });

      const met = stage.progress(1, 3);

      for (const offset of [-15, 15])
        stage.line(
          [
            { x: 330, y: 372 + offset },
            { x: 390, y: 372 + offset }
          ],
          met,
          stage.ground.accent,
          12
        );

      stage.reveal(2, 3, { x: 360, y: 830, width: 616, height: 330 }, () =>
        stage.display(why, { x: 360, y: 830, width: 616, height: 330 }, { size: 86 })
      );
    }
  }),

  decision: defineScene({
    use: 'to show how a condition decides what follows: if this, then that.',
    fields: {
      question: shown(60, 'What to ask.'),
      options: z
        .array(
          z.object({ answer: shown(20, 'An answer.'), result: shown(60, 'What follows from it.') })
        )
        .min(2)
        .max(3)
    },
    draw(stage: Stage, { question, options }) {
      const asked = { x: 360, y: 235, width: 616, height: 270 };
      const places = rows({ x: 385, y: 735, width: 590, height: 620 }, options.length, 26, 260);
      const trunk = 60;

      for (const [index, { answer, result }] of options.entries()) {
        const box = places[index]!;
        const fill = stage.tint(index ? index + 1 : 0);
        const [label, text] = split(box, 0.35, 0);
        const edge = box.x - box.width / 2;
        const from = index ? places[index - 1]! : asked;

        stage.line(
          [
            { x: trunk, y: from.y },
            { x: trunk, y: label.y },
            { x: edge, y: label.y }
          ],
          stage.progress(index, options.length, 0.4),
          stage.ground.accent,
          9
        );
        stage.reveal(index, options.length, box, () => {
          stage.surface(box);
          stage.surface(label, fill, true);
          stage.words(answer, inset(label, 28, 8), {
            size: 58,
            align: 'left',
            on: fill,
            family: stage.style.display.family
          });
          stage.words(result, inset(text, 22, 8), {
            size: 48,
            align: 'left',
            on: stage.style.sheet
          });
        });
      }

      stage.surface(asked, stage.tint(1));
      stage.display(question, inset(asked, 36, 24), {
        size: 76,
        align: 'center',
        on: stage.tint(1)
      });
    }
  }),

  spectrum: defineScene({
    use: 'to place things along a scale between two extremes.',
    fields: {
      left: shown(20, 'One extreme.'),
      right: shown(20, 'The other extreme.'),
      marks: z
        .array(
          z.object({
            name: shown(28, 'What is placed.'),
            at: z
              .number()
              .min(0)
              .max(100)
              .describe('Its place, 0 at the left end, 100 at the right.')
          })
        )
        .min(1)
        .max(4)
    },
    draw(stage: Stage, { left, right, marks }) {
      const scale = { from: 90, to: 630, y: 610 };
      const drawn = settle(stage.moment.time / 0.8);

      stage.line(
        [
          { x: scale.from, y: scale.y },
          { x: scale.to, y: scale.y }
        ],
        drawn,
        stage.ground.ink,
        14
      );
      stage.words(
        left,
        { x: 195, y: 125, width: 280, height: 110 },
        { size: 56, align: 'left', family: stage.style.display.family }
      );
      stage.words(
        right,
        { x: 525, y: 125, width: 280, height: 110 },
        { size: 56, align: 'right', family: stage.style.display.family }
      );

      for (const [index, { name, at }] of [...marks].sort((a, b) => a.at - b.at).entries()) {
        const x = scale.from + (at / 100) * (scale.to - scale.from);
        const level = [-180, 180, -345, 345][index]!;
        const box = {
          x: Math.min(527, Math.max(193, x)),
          y: scale.y + level,
          width: 330,
          height: 144
        };
        const fill = stage.tint(index);

        stage.reveal(index, marks.length, box, () => {
          stage.line(
            [
              { x, y: scale.y },
              { x, y: scale.y + level * 0.7 }
            ],
            1,
            stage.ground.accent,
            6
          );
          stage.surface(box, fill);
          stage.words(name, inset(box, 14, 12), { size: 46, align: 'center', on: fill });
          stage.shape(oval(x, scale.y, 20), { fill, solid: true });
        });
      }
    }
  }),

  layers: defineScene({
    use: 'to show what rests on what: strata, levels of a system, a hierarchy.',
    fields: {
      title,
      layers: spokenList(
        { name: shown(24, 'The layer.'), note: shown(40, 'What it does.').optional() },
        'The layers, from the bottom one up.'
      )
    },
    list: { field: 'layers', most: 5 },
    draw(stage: Stage, { title: heading, layers }) {
      const places = rows(stage.title(heading, 190), layers.length, 10, 170).toReversed();

      for (const [index, { name, note }] of layers.entries()) {
        const narrower = (index / layers.length) * 100;
        const place = places[index]!;
        const box = { ...place, width: place.width - narrower };
        const fill = stage.tint(index);
        const slant = 26;

        stage.reveal(index, layers.length, box, () => {
          const [top, bottom] = [box.y - box.height / 2, box.y + box.height / 2];
          const half = box.width / 2;

          stage.shape(
            polygon([
              { x: box.x - half + slant, y: top },
              { x: box.x + half - slant, y: top },
              { x: box.x + half, y: bottom },
              { x: box.x - half, y: bottom }
            ]),
            { fill, solid: true }
          );

          const text = inset(box, 28, 6);
          const [upper, lower] = split(text, note ? 0.44 : 1, 0);

          stage.words(name, upper, {
            size: 50,
            align: 'center',
            on: fill,
            family: stage.style.display.family
          });

          if (note) stage.words(note, lower, { size: 34, align: 'center', on: fill });
        });
      }
    }
  }),

  venn: defineScene({
    use: 'to show what two things share and what only one of them has.',
    fields: {
      left: shown(20, 'One thing.'),
      right: shown(20, 'The other.'),
      only_left: shown(40, 'What only the first has.'),
      both: shown(40, 'What they share.'),
      only_right: shown(40, 'What only the second has.')
    },
    draw(stage: Stage, { left, right, only_left, both, only_right }) {
      const [upper, lower] = [
        { x: 300, y: 385, fill: stage.tint(0) },
        { x: 420, y: 765, fill: stage.tint(1) }
      ];

      for (const { x, y, fill } of [upper, lower])
        stage.shape(oval(x, y, 285), { fill, solid: true });

      stage.words(
        left,
        { x: 300, y: 190, width: 330, height: 90 },
        { size: 58, align: 'center', on: upper.fill, family: stage.style.display.family }
      );
      stage.words(
        right,
        { x: 420, y: 960, width: 330, height: 90 },
        { size: 58, align: 'center', on: lower.fill, family: stage.style.display.family }
      );

      const texts = [
        { text: only_left, box: { x: 290, y: 340, width: 440, height: 150 }, fill: upper.fill },
        { text: only_right, box: { x: 430, y: 815, width: 440, height: 150 }, fill: lower.fill },
        { text: both, box: { x: 360, y: 575, width: 470, height: 140 }, fill: stage.style.sheet }
      ];

      for (const [index, { text, box, fill }] of texts.entries())
        stage.reveal(index, 3, box, () =>
          index === 2
            ? stage.card(text, box, { size: 44, align: 'center', fill })
            : stage.words(text, box, { size: 44, align: 'center', on: fill })
        );
    }
  })
};
