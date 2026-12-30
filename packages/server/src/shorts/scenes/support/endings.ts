import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { clamp, pop, pulse, settle, spell, sway } from '../../drawing/support/motion.ts';
import { oval, rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { AREA } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { hasDrawing } from './arranging.ts';
import { swelling } from './attention.ts';
import { defineScene, spokenList, symbol } from './define-scene.ts';
import { between, BOTTOM, loud, TOP } from './room.ts';
import { body, heading, matching, sameSize } from './same-size.ts';
import { waiting } from './waiting.ts';

const THINKING = 3;

const RIGHT = '#2fae66';

/** How long the right answer stays on screen. */
const ANSWERED = 1.5;

/** A tick, drawn from left to right as `progress` goes to 1. */
function tick(stage: Stage, { x, y }: Point, size: number, progress: number): void {
  stage.line(
    [
      { x: x - size * 0.24, y: y + size * 0.02 },
      { x: x - size * 0.06, y: y + size * 0.2 },
      { x: x + size * 0.26, y: y - size * 0.18 }
    ],
    progress,
    stage.on(RIGHT),
    size * 0.11
  );
}

/** The time left to think, as a number and a line that shrinks towards it. */
function countdown(stage: Stage, y: number, left: number): void {
  const badge = { x: 624, y };
  const end = badge.x - 66;
  const share = clamp(left / THINKING);

  if (left <= 0) {
    stage.shape(oval(badge.x, y, 44), { fill: RIGHT, solid: true });
    tick(stage, badge, 88, settle(-left / 0.3));
  } else
    apart(stage.canvas, () => {
      stage.zoom(badge, 1 + 0.14 * spell(THINKING * (1 - share), { every: 1, share: 0.4 }));
      stage.badge(String(Math.ceil(share * THINKING)), badge, stage.tint(1), 88);
    });

  stage.line(
    [
      { x: end, y },
      { x: end - (end - 62) * (left > 0 ? share : settle(-left / 0.4)), y }
    ],
    1,
    left > 0 ? stage.ground.accent : RIGHT,
    16
  );
}

interface Answer {
  readonly text: string;
  readonly size: number;
}

/** Where the sign of an answer goes, and its words. */
function optionParts(box: Box) {
  const [side, rest] = split(box, 0.17, { gap: 8, side: 'across' });

  return { side, words: inset(rest, 14, 8) };
}

/** An answer to choose from: its letter and its text on a sheet. */
function drawOption(
  stage: Stage,
  box: Box,
  { letter, fill, text, size }: Answer & { letter: string; fill: string }
): void {
  const { side, words } = optionParts(box);

  stage.surface(box, stage.style.sheet);
  stage.badge(letter, side, fill, 76);
  stage.words(text, words, { size, align: 'left', on: stage.style.sheet });
}

/** The same answer once it is known: the right one stands out, the others step back. */
function drawOutcome(
  stage: Stage,
  box: Box,
  { right, since, text, size }: Answer & { right: boolean; since: number }
): void {
  const { side, words } = optionParts(box);
  const fill = right ? RIGHT : stage.style.sheet;

  apart(stage.canvas, () => {
    if (right) stage.zoom(box, 1 + 0.04 * pop(since / 0.4));
    else stage.canvas.globalAlpha *= 0.72;

    stage.surface(box, fill, right);

    if (right)
      apart(stage.canvas, () => {
        stage.zoom(side, 1 + 0.12 * pulse(since, { every: 0.75 }));
        tick(stage, side, 104, settle(since / 0.3));
      });

    stage.words(text, words, { size, align: 'left', on: fill });
  });
}

/** Rows for the answers at the bottom of the scene. The fewer there are, the taller each one is. */
function optionPlaces(count: number): Box[] {
  const [gap, each] = [18, 200 - 20 * count];
  const height = each * count + gap * (count - 1);

  return rows(between(BOTTOM - height, BOTTOM), count, { gap });
}

/** A short stroke under words that stand alone, which keeps stretching and drawing in. */
function underscore(stage: Stage, { x, y }: Point): void {
  const { time } = stage.moment;

  apart(stage.canvas, () => {
    stage.zoom({ x, y }, 1 + 0.18 * stage.awake * sway(time, { every: 2.6 }));
    stage.line(
      [
        { x: x - 80, y },
        { x: x + 80, y }
      ],
      settle((time - 0.4) / 0.6),
      stage.ground.accent,
      12
    );
  });
}

export const endings = {
  quick_quiz: defineScene({
    use: 'to check what the viewer remembers, leaving a moment to answer.',
    pause: THINKING + ANSWERED,
    fields: {
      question: shown(80, 'The question.'),
      options: z.array(shown(24, 'A possible answer.')).min(2).max(4).describe('The answers.'),
      answer: z.number().int().min(1).max(4).describe('Which option is right, counted from 1.')
    },
    check: {
      rule: 'The options all differ, and the answer is the number of one of them.',
      breaks: ({ options, answer }) => {
        if (new Set(options).size < options.length) return ['options'];

        return answer > options.length ? ['answer'] : undefined;
      }
    },
    question: ({ question, options, answer }) => ({ question, options, answer }),
    draw(stage: Stage, { question, options, answer }) {
      const places = optionPlaces(options.length);
      const { time, duration } = stage.moment;
      const left = duration - ANSWERED - time;
      const top = places[0]!.y - places[0]!.height / 2;
      const size = sameSize(stage, options, optionParts(places[0]!).words, { size: 84 });

      stage.display(question, between(TOP, top - 136));
      countdown(stage, top - 70, left);

      for (const [index, text] of options.entries()) {
        const box = places[index]!;

        if (left <= 0) {
          drawOutcome(stage, box, {
            text,
            size,
            right: index + 1 === answer,
            since: -left
          });
          continue;
        }

        apart(stage.canvas, () => {
          stage.canvas.globalAlpha *= clamp((time - 0.15 * index) * 5 + 0.2);
          drawOption(stage, box, {
            letter: 'ABCD'[index]!,
            fill: stage.tint(index),
            text,
            size
          });
        });
      }
    }
  }),

  memory_trick: defineScene({
    use: 'to give an acronym or a phrase whose letters stand for things to remember.',
    fields: {
      phrase: shown(40, 'The acronym or phrase.'),
      letters: spokenList(
        { letter: shown(3, 'The letter.'), stands_for: shown(22, 'What it stands for.') },
        'What each letter stands for.'
      )
    },
    list: {
      field: 'letters',
      most: 7,
      read: ({ letter, stands_for }) => [letter, stands_for]
    },
    draw(stage: Stage, { phrase, letters }) {
      const places = rows(stage.title(phrase, 190), letters.length, { gap: 14, tallest: 210 }).map(
        (box) => {
          const [side, rest] = split(box, 0.22, { gap: 26, side: 'across' });

          return { box, side, inside: inset(side, 8, 4), rest };
        }
      );
      const signs = matching(
        stage,
        letters.map(({ letter }, index) => [letter, places[index]!.inside]),
        heading(stage, 120)
      );
      const type = matching(
        stage,
        letters.map(({ stands_for }, index) => [stands_for, places[index]!.rest]),
        body(stage, 96)
      );

      for (const [index, { letter, stands_for }] of letters.entries()) {
        const { box, side, inside, rest } = places[index]!;
        const fill = stage.tint(index);

        waiting(stage, index, letters.length, rectangle(side, stage.style.corner));
        stage.reveal(index, letters.length, box, () => {
          swelling(stage, index, letters.length, side, () => {
            stage.surface(side, fill, true);
            stage.words(letter, inside, { ...signs, align: 'center', on: fill });
          });
          stage.words(stands_for, rest, { ...type, align: 'left' });
        });
      }
    }
  }),

  takeaway: defineScene({
    use: 'to end on the one thing to remember.',
    fields: { takeaway: shown(70, 'The thing to remember, in one sentence.'), symbol },
    draw(stage: Stage, { takeaway, symbol: drawing }) {
      const { time } = stage.moment;
      const disc = { x: 360, y: 290, size: 380 };
      const drawn = hasDrawing(drawing);
      const fill = stage.tint(1);

      if (drawn)
        apart(stage.canvas, () => {
          stage.zoom(disc, 0.7 + 0.3 * pop(time / 0.6), -4);
          stage.shape(oval(disc.x, disc.y, disc.size / 2), { fill, solid: true });
          stage.symbol(drawing, { ...disc, size: 250 }, { line: stage.on(fill) });
        });

      const { height } = stage.display(
        takeaway,
        drawn ? { ...AREA, y: 785, height: 530 } : { ...AREA, height: 830 },
        { size: loud(stage), align: 'center' }
      );

      if (!drawn) underscore(stage, { x: AREA.x, y: AREA.y + height / 2 + 50 });
    }
  })
};
