import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { clamp, pop, pulse, settle, spell, sway } from '../../drawing/support/motion.ts';
import { at, oval, rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { AREA, BOTTOM, LEFT, RIGHT, TOP } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { hasSymbol } from './arranging.ts';
import { swelling } from './attention.ts';
import { defineScene, spokenList, symbol } from './define-scene.ts';
import { CORRECT, tick } from './marks.ts';
import { between, loud } from './room.ts';
import { body, heading, matching, sameSize } from './same-size.ts';
import { drawPlaceholder } from './waiting.ts';

/** How long the viewer has to think, in seconds. */
const THINKING = 3;

/** How long the right answer then stays on screen, in seconds. */
const ANSWERED = 1.5;

/** The size of the badge with the seconds left, and of the tick that takes its place. */
const TIME_BADGE = 88;

/** The time left to think, as a number and a line that shrinks towards it. */
function countdown(stage: Stage, y: number, timeLeft: number): void {
  const badge = at(RIGHT - TIME_BADGE / 2, y);
  const seconds = Math.min(THINKING, timeLeft);
  const ticking = 0.14 * spell(THINKING - seconds, { every: 1, share: 0.4 });

  apart(stage.canvas, () => {
    stage.zoom(badge, 1 + ticking);
    stage.badge(String(Math.ceil(seconds)), badge, stage.tint(1), TIME_BADGE);
  });
  timeLine(stage, badge, seconds / THINKING, stage.ground.accent);
}

/** What the countdown turns into: a tick, and the line growing back, `since` seconds after it. */
function timeUp(stage: Stage, y: number, since: number): void {
  const badge = at(RIGHT - TIME_BADGE / 2, y);

  stage.shape(oval(badge.x, badge.y, TIME_BADGE / 2), { fill: CORRECT, solid: true });
  tick(stage, badge, TIME_BADGE, settle(since / 0.3));
  timeLine(stage, badge, settle(since / 0.4), CORRECT);
}

/** A line from the badge towards the left of the scene, `share` of the way there. */
function timeLine(stage: Stage, badge: Point, share: number, colour: string): void {
  stage.line([at(badge.x - 66, badge.y), at(LEFT + 10, badge.y)], share, colour, 16);
}

interface Answer {
  readonly text: string;
  readonly size: number;
}

/** Where the sign of an answer goes, which is its letter or a tick, and its words. */
function optionParts(box: Box) {
  const [sign, rest] = split(box, 0.17, { gap: 8, side: 'across' });

  return { sign, words: inset(rest, 14, 8) };
}

/** An answer to choose from: its letter and its text on a sheet. */
function drawOption(
  stage: Stage,
  box: Box,
  { letter, fill, text, size }: Answer & { letter: string; fill: string }
): void {
  const { sign, words } = optionParts(box);

  stage.surface(box, stage.style.sheet);
  stage.badge(letter, sign, fill, 76);
  stage.words(text, words, { size, align: 'left', on: stage.style.sheet });
}

/** The same answer once it is known: the right one stands out, the others step back. */
function drawOutcome(
  stage: Stage,
  box: Box,
  { right, since, text, size }: Answer & { right: boolean; since: number }
): void {
  const { sign, words } = optionParts(box);
  const fill = right ? CORRECT : stage.style.sheet;

  apart(stage.canvas, () => {
    if (right) stage.zoom(box, 1 + 0.04 * pop(since / 0.4));
    else stage.canvas.globalAlpha *= 0.72;

    stage.surface(box, fill, right);

    if (right)
      apart(stage.canvas, () => {
        stage.zoom(sign, 1 + 0.12 * pulse(since, { every: 0.75 }));
        tick(stage, sign, 104, settle(since / 0.3));
      });

    stage.words(text, words, { size, align: 'left', on: fill });
  });
}

/** Rows for the answers at the bottom of the scene. The fewer there are, the taller each one is. */
function optionPlaces(count: number): Box[] {
  const gap = 18;
  const each = 200 - 20 * count;
  const height = each * count + gap * (count - 1);

  return rows(between(BOTTOM - height, BOTTOM), count, { gap });
}

/** The answers to choose from, which fade in one after the other. */
function drawOptions(
  stage: Stage,
  options: readonly string[],
  places: readonly Box[],
  size: number
): void {
  for (const [index, text] of options.entries()) {
    // The first one already shows a little in the frame the scene opens with.
    const opacity = clamp(0.2 + (stage.moment.time - 0.15 * index) * 5);

    apart(stage.canvas, () => {
      stage.canvas.globalAlpha *= opacity;
      drawOption(stage, places[index]!, {
        letter: 'ABCD'[index]!,
        fill: stage.tint(index),
        text,
        size
      });
    });
  }
}

/** The room of one letter, what it stands for next to it, and the box around both. */
function letterPlaces(area: Box, count: number) {
  return rows(area, count, { gap: 14, tallest: 210 }).map((box) => {
    const [tile, meaning] = split(box, 0.22, { gap: 26, side: 'across' });

    return { box, tile, letter: inset(tile, 8, 4), meaning };
  });
}

/** A short stroke under words that stand alone, which keeps stretching and drawing in. */
function underscore(stage: Stage, middle: Point): void {
  const { time } = stage.moment;
  const { x, y } = middle;
  const stretching = 0.18 * stage.awake * sway(time, { every: 2.6 });

  apart(stage.canvas, () => {
    stage.zoom(middle, 1 + stretching);
    stage.line([at(x - 80, y), at(x + 80, y)], settle((time - 0.4) / 0.6), stage.ground.accent, 12);
  });
}

const DISC_RADIUS = 190;

/** A drawing that pops up on a disc, tilted a little. */
function largeDrawingOnDisc(stage: Stage, drawing: string | undefined, middle: Point): void {
  const fill = stage.tint(1);
  const arriving = 0.7 + 0.3 * pop(stage.moment.time / 0.6);

  apart(stage.canvas, () => {
    stage.zoom(middle, arriving, -4);
    stage.shape(oval(middle.x, middle.y, DISC_RADIUS), { fill, solid: true });
    stage.symbol(drawing, { ...middle, size: 250 }, { line: stage.on(fill) });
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
      const { time, duration } = stage.moment;
      const timeLeft = duration - ANSWERED - time;
      const places = optionPlaces(options.length);
      const first = places[0]!;
      const optionsTop = first.y - first.height / 2;
      const countdownY = optionsTop - 70;
      const size = sameSize(stage, options, optionParts(first).words, { size: 84 });

      stage.display(question, between(TOP, optionsTop - 136));

      if (timeLeft > 0) {
        countdown(stage, countdownY, timeLeft);
        drawOptions(stage, options, places, size);

        return;
      }

      timeUp(stage, countdownY, -timeLeft);

      for (const [index, text] of options.entries())
        drawOutcome(stage, places[index]!, {
          text,
          size,
          right: index + 1 === answer,
          since: -timeLeft
        });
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
      const count = letters.length;
      const places = letterPlaces(stage.title(phrase, 190), count);
      const letterType = matching(
        stage,
        letters.map(({ letter }, index) => [letter, places[index]!.letter]),
        heading(stage, 120)
      );
      const meaningType = matching(
        stage,
        letters.map(({ stands_for }, index) => [stands_for, places[index]!.meaning]),
        body(stage, 96)
      );

      for (const [index, { letter, stands_for }] of letters.entries()) {
        const place = places[index]!;
        const fill = stage.tint(index);

        drawPlaceholder(stage, index, count, rectangle(place.tile, stage.style.corner));
        stage.reveal(index, count, place.box, () => {
          swelling(stage, index, count, place.tile, () => {
            stage.surface(place.tile, fill, true);
            stage.words(letter, place.letter, { ...letterType, align: 'center', on: fill });
          });
          stage.words(stands_for, place.meaning, { ...meaningType, align: 'left' });
        });
      }
    }
  }),

  takeaway: defineScene({
    use: 'to end on the one thing to remember.',
    fields: { takeaway: shown(70, 'The thing to remember, in one sentence.'), symbol },
    draw(stage: Stage, { takeaway, symbol: drawing }) {
      const drawn = hasSymbol(drawing);
      const room = drawn ? between(520, BOTTOM) : { ...AREA, height: 830 };

      if (drawn) largeDrawingOnDisc(stage, drawing, at(AREA.x, TOP + DISC_RADIUS));

      const { height } = stage.display(takeaway, room, { size: loud(stage), align: 'center' });

      if (!drawn) underscore(stage, at(AREA.x, AREA.y + height / 2 + 50));
    }
  })
};
