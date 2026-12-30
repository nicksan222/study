import { text as localized } from '@study/localization';
import { z } from 'zod';

import type { HabitName } from '../../drawing/support/habits.ts';
import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { at, oval, rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { hasDrawing, traced } from './arranging.ts';
import { swelling } from './attention.ts';
import { leftPart, squareIn, withoutLeft } from './box-parts.ts';
import { divider } from './comparing.ts';
import { defineScene, spokenList, symbol, title } from './define-scene.ts';
import { WRONG } from './marks.ts';
import { BOTTOM, LEFT } from './room.ts';
import { body, heading, matching, widthOf } from './same-size.ts';
import { waiting } from './waiting.ts';

/** How wide the square is that the drawing of a point is on. */
const TILE = 136;

export const keyPoints = defineScene({
  use: 'to list things that belong together in no particular order, however many there are.',
  fields: {
    title,
    points: spokenList({ text: shown(50, 'The point.'), symbol }, 'The points.')
  },
  list: {
    field: 'points',
    most: 4,
    read: ({ text }) => [text]
  },
  draw(stage: Stage, { title: name, points }) {
    const illustrated = points.some((point) => hasDrawing(point.symbol));
    const places = rows(stage.title(name, 180), points.length, { gap: 24, tallest: 300 });
    // With drawings, the text is beside a tile; without any, it is on a card as large as its place.
    const entries = places.map((place, index) => ({
      ...points[index]!,
      place,
      surface: illustrated ? squareIn(leftPart(place, TILE)) : place,
      room: illustrated ? withoutLeft(place, TILE + 24) : inset(place, 20, 8)
    }));
    const type = matching(
      stage,
      entries.map(({ text, room }) => [text, room]),
      body(stage, illustrated ? 63 : 120)
    );

    for (const [index, { text, symbol: drawing, place, surface, room }] of entries.entries()) {
      const fill = stage.tint(stage.moment.first + index);

      waiting(stage, index, points.length, rectangle(surface, stage.style.corner));
      stage.reveal(index, points.length, place, () => {
        if (illustrated) drawTile(stage, surface, fill, drawing);
        else {
          stage.surface(surface, fill, true);
          traced(stage, index, points.length, surface);
        }

        stage.words(text, room, { ...type, align: 'left', on: illustrated ? undefined : fill });
      });
    }
  }
});

/** A drawing on a square of its colour, or a dot when there is no such drawing. */
function drawTile(stage: Stage, tile: Box, fill: string, drawing: string | undefined): void {
  const { x, y, width } = tile;

  stage.shape(rectangle(tile, stage.style.corner), { fill, solid: true });

  const found = stage.symbol(
    drawing,
    { x, y, size: width * 0.72 },
    { line: stage.on(fill), shade: stage.style.sheet }
  );

  if (!found)
    stage.idle('hover', tile, () =>
      stage.shape(oval(x, y, width * 0.15), { fill: stage.on(fill), solid: true })
    );
}

interface Verdict {
  readonly colour: string;
  /** What is drawn on the disc, one stroke after the other, if the disc had a radius of 1. */
  readonly strokes: readonly (readonly Point[])[];
  readonly habit: HabitName;
}

/** A tick that nods along. */
const TICK: Verdict = {
  colour: '#17804a',
  strokes: [[at(-0.44, 0.02), at(-0.1, 0.36), at(0.46, -0.36)]],
  habit: 'rock'
};

/** A cross that shakes its head. */
const CROSS: Verdict = {
  colour: WRONG,
  strokes: [
    [at(-0.36, -0.36), at(0.36, 0.36)],
    [at(0.36, -0.36), at(-0.36, 0.36)]
  ],
  habit: 'tick'
};

/** A tick or a cross on a disc that fills the width of `box`, with `progress` of it written. */
function drawVerdict(stage: Stage, verdict: Verdict, box: Box, progress: number): void {
  const { colour, strokes, habit } = verdict;
  const radius = box.width / 2;
  const line = stage.on(colour);

  stage.idle(habit, box, () => {
    stage.shape(oval(box.x, box.y, radius), {
      fill: colour,
      line,
      width: 5,
      solid: true,
      full: true
    });

    for (const [index, stroke] of strokes.entries()) {
      const points = stroke.map(({ x, y }) => at(box.x + x * radius, box.y + y * radius));

      stage.line(points, progress * strokes.length - index, line, radius * 0.24);
    }
  });
}

export const checklist = defineScene({
  use: 'to say what to do and what to avoid, or which statements are true.',
  fields: {
    title,
    items: spokenList(
      {
        text: shown(50, 'The entry.'),
        good: z
          .boolean()
          .describe(
            'True for a tick, false for a cross. A crossed entry is read aloud as wrong; its own line can say why.'
          )
      },
      'The entries.'
    )
  },
  list: {
    field: 'items',
    most: 4,
    read: ({ text, good }, language) => [
      good ? text : localized(language, 'ShortsWrongEntry', { entry: text })
    ]
  },
  draw(stage: Stage, { title: name, items }) {
    const margin = 14;
    const room = stage.title(name, 180);
    const places = rows(inset(room, 26, margin), items.length, { gap: 0, tallest: 280 });
    const { height } = places[0]!;
    const disc = 2 * Math.min(58, height * 0.29);
    const entries = places.map((place, index) => ({
      ...items[index]!,
      place,
      mark: squareIn(leftPart(place, disc)),
      written: inset(withoutLeft(place, disc + 22), 0, 7)
    }));
    const type = matching(
      stage,
      entries.map(({ text, written }) => [text, written]),
      body(stage, 100)
    );
    const { sheet } = stage.style;

    stage.surface({ ...room, height: height * items.length + 2 * margin }, sheet, true);

    for (const [index, { text, good, place, mark, written }] of entries.entries()) {
      if (index > 0) divider(stage, place, place.y - place.height / 2, sheet);

      stage.reveal(index, items.length, place, () => {
        drawVerdict(stage, good ? TICK : CROSS, mark, stage.progress(index, items.length, 0.5));
        stage.words(text, written, { ...type, align: 'left', on: sheet });
      });
    }
  }
});

/** Where the line of a timeline runs down the frame. */
const LINE = 76;

export const timeline = defineScene({
  use: 'to put dated events in order, however many there are.',
  fields: {
    title,
    events: spokenList(
      { when: shown(14, 'The date or time.'), what: shown(48, 'What happened.') },
      'The events, earliest first.'
    )
  },
  list: {
    field: 'events',
    most: 3,
    read: ({ when, what }) => [when, what]
  },
  draw(stage: Stage, { title: name, events }) {
    const places = rows(stage.title(name, 140), events.length, { gap: 18, tallest: 330 });
    const entries = places.map((place, index) => {
      const besideLine = withoutLeft(place, LINE + 38 - LEFT);
      // The date is above, on a flag as wide as it needs, and what happened below.
      const [above, below] = split(besideLine, 0.33, { gap: 14 });

      return { ...events[index]!, place, above, date: inset(above, 22, 2), below };
    });
    const dates = matching(
      stage,
      entries.map(({ when, date }) => [when, date]),
      heading(stage, 110)
    );
    const type = matching(
      stage,
      entries.map(({ what, below }) => [what, below]),
      body(stage, 100)
    );

    drawTimeline(
      stage,
      entries.map(({ above }) => above.y)
    );

    for (const [index, { when, what, place, above, date, below }] of entries.entries()) {
      const fill = stage.tint(stage.current(index, events.length) ? 1 : 0);
      const flag = leftPart(above, widthOf(stage, [when, date], dates) + 44);
      const dot = { x: LINE, y: above.y };

      waiting(stage, index, events.length, rectangle(flag, stage.style.corner));
      stage.reveal(index, events.length, { ...place, x: LINE }, () => {
        const drawDot = () => stage.shape(oval(dot.x, dot.y, 22), { fill, solid: true });

        swelling(stage, index, events.length, dot, drawDot, 0.25);
        stage.surface(flag, fill, true);
        stage.words(when, inset(flag, 20, 2), { ...dates, on: fill });
        stage.words(what, below, { ...type, align: 'left', sits: 'top' });
      });
    }
  }
});

/** The line through the dots at these heights. It runs on past the scene when the list does. */
function drawTimeline(stage: Stage, dots: readonly number[]): void {
  const { first, total } = stage.moment;
  const [firstDot, lastDot] = [dots[0]!, dots.at(-1)!];
  const goesOn = first + dots.length < total;
  const line = [
    { x: LINE, y: first > 0 ? firstDot - 46 : firstDot },
    { x: LINE, y: goesOn ? BOTTOM + 14 : lastDot }
  ];
  const drawn = stage.progress(0, 1, 1.4);

  stage.line(line, drawn, stage.ground.ink, 8);
  stage.travel(line, drawn, { colour: stage.ground.accent, radius: 13, seconds: 3.6 });
}

export const vocabulary = defineScene({
  use: 'to learn words with their meanings or translations, however many there are.',
  fields: {
    title,
    words: spokenList(
      { word: shown(24, 'The word.'), meaning: shown(40, 'Its meaning or translation.') },
      'The words.'
    )
  },
  list: {
    field: 'words',
    most: 3,
    read: ({ word, meaning }) => [word, meaning]
  },
  draw(stage: Stage, { title: name, words }) {
    const places = rows(stage.title(name, 150), words.length, { gap: 26, tallest: 330 });
    const entries = places.map((place, index) => {
      const card = inset(place, 6, 0);
      // The word is on the card itself, its meaning on a sheet in the lower part.
      const [above, lower] = split(inset(card, 12), 0.4, { gap: 4 });

      return {
        ...words[index]!,
        card,
        lower,
        wordRoom: inset(above, 14, 0),
        meaningRoom: inset(lower, 14, 4)
      };
    });
    const names = matching(
      stage,
      entries.map(({ word, wordRoom }) => [word, wordRoom]),
      heading(stage, 110)
    );
    const meanings = matching(
      stage,
      entries.map(({ meaning, meaningRoom }) => [meaning, meaningRoom]),
      body(stage, 100)
    );
    const { sheet } = stage.style;

    for (const [index, entry] of entries.entries()) {
      const { card, lower } = entry;
      const placeInList = stage.moment.first + index;
      const fill = stage.tint(placeInList);
      // Neighbours lean to opposite sides, like cards put down by hand.
      const lean = placeInList % 2 ? 1.1 : -1.1;

      waiting(stage, index, words.length, rectangle(card, stage.style.corner));
      stage.reveal(index, words.length, card, () => {
        stage.zoom(card, 1, lean);
        stage.surface(card, fill, true);
        stage.words(entry.word, entry.wordRoom, { ...names, align: 'left', on: fill });
        stage.surface(lower, sheet, true);
        stage.words(entry.meaning, entry.meaningRoom, { ...meanings, align: 'left', on: sheet });
        traced(stage, index, words.length, card);
      });
    }
  }
});
