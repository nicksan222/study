import { inset, rows, split } from '../../drawing/support/layout.ts';
import { settle } from '../../drawing/support/motion.ts';
import { oval, rectangle } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { swelling } from './attention.ts';
import { defineScene, spokenList } from './define-scene.ts';
import { oneLineSize, sameSize } from './same-size.ts';
import { faint, waiting } from './waiting.ts';

export const working = {
  formula: defineScene({
    use: 'to give a formula and say what each letter stands for.',
    fields: {
      formula: shown(28, 'The formula, in plain characters such as "F = m × a".'),
      parts: spokenList(
        { letter: shown(6, 'A letter in the formula.'), meaning: shown(36, 'What it stands for.') },
        'The letters.',
        1
      )
    },
    list: {
      field: 'parts',
      most: 4,
      read: ({ letter, meaning }) => [letter, meaning]
    },
    draw(stage: Stage, { formula, parts }) {
      const family = stage.style.display.family;
      const [upper, lower] = split(
        { x: 360, y: 575, width: 640, height: 950 },
        0.66 - parts.length * 0.09,
        { gap: 44 }
      );
      const places = rows(lower, parts.length, { gap: 24, tallest: 300 }).map((place) =>
        split(place, 0.29, { gap: 30, side: 'across' })
      );
      const [sign, rest] = places[0]!;
      const letters = parts.map(({ letter }) => letter);
      const meanings = parts.map(({ meaning }) => meaning);
      const letterSize = oneLineSize(stage, letters, inset(sign, 14, 8), {
        size: 150,
        least: 40,
        family
      });
      const size = sameSize(stage, meanings, rest, { size: 110 });
      const inside = inset(upper, 28, 20);
      const [panel, tile] = [stage.tint(1), stage.tint(0)];

      stage.surface(upper, panel);
      stage.words(formula, inside, {
        size: oneLineSize(stage, [formula], inside, { size: 300, least: 90, family }),
        family,
        align: 'center',
        on: panel
      });

      for (const [index, { letter, meaning }] of parts.entries()) {
        const [side, words] = places[index]!;

        waiting(stage, index, parts.length, rectangle(side, stage.style.corner));
        stage.reveal(index, parts.length, side, () => {
          swelling(stage, index, parts.length, side, () => {
            stage.surface(side, tile);
            stage.words(letter, inset(side, 14, 8), {
              size: letterSize,
              family,
              align: 'center',
              on: tile
            });
          });
          stage.words(meaning, words, { size, align: 'left' });
        });
      }
    }
  }),

  worked_example: defineScene({
    use: 'to solve a problem step by step, with as many steps as it takes.',
    fields: {
      problem: shown(72, 'The problem.'),
      steps: spokenList(
        { work: shown(28, 'One line of working.') },
        'The working, line by line.',
        1
      ),
      answer: shown(30, 'The answer.')
    },
    list: {
      field: 'steps',
      most: 3,
      read: ({ work }) => [work]
    },
    draw(stage: Stage, { problem, steps, answer }) {
      const { first, total, time } = stage.moment;
      const family = stage.style.display.family;
      const finished = first + steps.length === total;
      const { height } = stage.words(
        problem,
        { x: 360, y: 193, width: 616, height: 186 },
        { size: 84, align: stage.style.align, sits: 'top' }
      );
      const under = 100 + height + 26;
      const [top, bottom] = [under + 34, finished ? 806 : 1050];
      const places = rows(
        { x: 360, y: (top + bottom) / 2, width: 616, height: bottom - top },
        steps.length,
        { gap: 14, tallest: 260 }
      ).map((place) => split(place, 0.12, { gap: 26, side: 'across' }));
      const size = oneLineSize(
        stage,
        steps.map(({ work }) => work),
        places[0]![1],
        { size: 120, least: 60, family }
      );

      stage.line(
        [
          { x: 52, y: under },
          { x: 668, y: under }
        ],
        settle(time / 0.6),
        stage.ground.accent,
        8
      );

      for (const [index, { work }] of steps.entries()) {
        const [sign, line] = places[index]!;

        waiting(stage, index, steps.length, oval(sign.x, sign.y, 42));
        stage.reveal(index, steps.length, line, () => {
          swelling(stage, index, steps.length, sign, () =>
            stage.badge(String(first + index + 1), sign, stage.tint(0), 84)
          );
          stage.words(work, line, { size, family, align: 'left' });
        });
      }

      if (!finished) return;

      const place = { x: 360, y: 940, width: 640, height: 220 };

      // The answer waits until the last step has been said.
      if (stage.progress(steps.length - 1, steps.length, 1.6) > 0.9)
        stage.card(answer, place, { size: 130, family, align: 'center', fill: stage.tint(1) });
      else faint(stage, rectangle(place, stage.style.corner));
    }
  })
};
