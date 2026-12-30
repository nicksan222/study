import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { settle } from '../../drawing/support/motion.ts';
import { at, oval, rectangle } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { swelling } from './attention.ts';
import { defineScene, spokenList } from './define-scene.ts';
import { between, BOTTOM, LEFT, RIGHT, TOP } from './room.ts';
import { heading, oneLineSize, sameSize } from './same-size.ts';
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
      // The formula gets less of the height the more letters there are to explain.
      const [panel, list] = split({ ...AREA, width: PANEL_WIDTH }, 0.66 - parts.length * 0.09, {
        gap: 44
      });

      drawFormula(stage, panel, formula);
      drawLetters(stage, list, parts);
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
      const finished = first + steps.length === total;
      const { height } = stage.words(problem, between(TOP, 286), {
        size: 84,
        align: stage.style.align,
        sits: 'top'
      });
      const underline = TOP + height + 26;
      const answerTop = 830;

      stage.line(
        [at(LEFT, underline), at(RIGHT, underline)],
        settle(time / 0.6),
        stage.ground.accent,
        8
      );
      drawWorking(
        stage,
        between(underline + 34, finished ? answerTop - 24 : BOTTOM),
        steps.map(({ work }) => work)
      );

      if (!finished) return;

      const room = between(answerTop, BOTTOM, PANEL_WIDTH);

      // The answer comes a little under a second after the narrator gets to the last step.
      if (stage.progress(steps.length - 1, steps.length, 1.6) > 0.9)
        stage.card(answer, room, { ...heading(stage, 130), align: 'center', fill: stage.tint(1) });
      else faint(stage, rectangle(room, stage.style.corner));
    }
  })
};

/** Filled panels are a little wider than the area, whose width is for words. */
const PANEL_WIDTH = AREA.width + 24;

function drawFormula(stage: Stage, panel: Box, formula: string): void {
  const fill = stage.tint(1);
  const room = inset(panel, 28, 20);
  const type = heading(stage, 300);

  stage.surface(panel, fill);
  stage.words(formula, room, {
    ...type,
    size: oneLineSize(stage, [formula], room, { ...type, least: 90 }),
    align: 'center',
    on: fill
  });
}

/** One row for each letter: a tile with the letter, and its meaning beside it. */
function drawLetters(
  stage: Stage,
  list: Box,
  parts: readonly { readonly letter: string; readonly meaning: string }[]
): void {
  const count = parts.length;
  const places = rows(list, count, { gap: 24, tallest: 300 }).map((row) => {
    const [tile, words] = split(row, 0.29, { gap: 30, side: 'across' });

    return { tile, words };
  });
  const letterIn = (tile: Box) => inset(tile, 14, 8);
  const type = heading(stage, 150);
  const letterSize = oneLineSize(
    stage,
    parts.map(({ letter }) => letter),
    letterIn(places[0]!.tile),
    { ...type, least: 40 }
  );
  const meaningSize = sameSize(
    stage,
    parts.map(({ meaning }) => meaning),
    places[0]!.words,
    { size: 110 }
  );
  const fill = stage.tint(0);

  for (const [index, { letter, meaning }] of parts.entries()) {
    const { tile, words } = places[index]!;

    waiting(stage, index, count, rectangle(tile, stage.style.corner));
    stage.reveal(index, count, tile, () => {
      swelling(stage, index, count, tile, () => {
        stage.surface(tile, fill);
        stage.words(letter, letterIn(tile), {
          ...type,
          size: letterSize,
          align: 'center',
          on: fill
        });
      });
      stage.words(meaning, words, { size: meaningSize, align: 'left' });
    });
  }
}

/** The lines of working under each other, each beside a badge with its number. */
function drawWorking(stage: Stage, room: Box, lines: readonly string[]): void {
  const count = lines.length;
  const places = rows(room, count, { gap: 14, tallest: 260 }).map((row) => {
    const [badge, words] = split(row, 0.12, { gap: 26, side: 'across' });

    return { badge, words };
  });
  const type = heading(stage, 120);
  const size = oneLineSize(stage, lines, places[0]!.words, { ...type, least: 60 });
  const badgeSize = 84;

  for (const [index, line] of lines.entries()) {
    const { badge, words } = places[index]!;
    const number = String(stage.moment.first + index + 1);

    waiting(stage, index, count, oval(badge.x, badge.y, badgeSize / 2));
    stage.reveal(index, count, words, () => {
      swelling(stage, index, count, badge, () =>
        stage.badge(number, badge, stage.tint(0), badgeSize)
      );
      stage.words(line, words, { ...type, size, align: 'left' });
    });
  }
}
