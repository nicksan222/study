import { text as localized } from '@study/localization';
import { z } from 'zod';

import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { oval, rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { hasDrawing, traced } from './arranging.ts';
import { swelling } from './attention.ts';
import { divider } from './comparing.ts';
import { defineScene, spokenList, symbol, title } from './define-scene.ts';
import { WRONG } from './marks.ts';
import { body, heading, matching, widthOf } from './same-size.ts';
import { waiting } from './waiting.ts';

/** The part of a box from `from` pixels after its left edge on. */
const after = (box: Box, from: number): Box => ({
  ...box,
  x: box.x + from / 2,
  width: box.width - from
});

/** The first `width` pixels of a box. */
const start = (box: Box, width: number): Box => ({
  ...box,
  x: box.x - (box.width - width) / 2,
  width
});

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
    const places = rows(stage.title(name, 180), points.length, { gap: 24, tallest: 300 });
    const drawn = points.some((point) => hasDrawing(point.symbol));
    const mark = 136;
    const texts = places.map((place) => (drawn ? after(place, mark + 24) : inset(place, 20, 8)));
    const type = matching(
      stage,
      points.map(({ text }, index) => [text, texts[index]!]),
      body(stage, drawn ? 63 : 120)
    );

    for (const [index, { text, symbol: drawing }] of points.entries()) {
      const place = places[index]!;
      const fill = stage.tint(stage.moment.first + index);

      waiting(
        stage,
        index,
        points.length,
        rectangle(drawn ? square(start(place, mark)) : place, stage.style.corner)
      );
      stage.reveal(index, points.length, place, () => {
        if (drawn) tile(stage, start(place, mark), fill, drawing);
        else {
          stage.surface(place, fill, true);
          traced(stage, index, points.length, place);
        }

        stage.words(text, texts[index]!, {
          ...type,
          align: 'left',
          ...(!drawn && { on: fill })
        });
      });
    }
  }
});

/** The middle of a box, no taller than it is wide. */
const square = (box: Box): Box => ({ ...box, height: Math.min(box.height, box.width) });

/** A drawing on a square of its colour, or a dot when there is no such drawing. */
function tile(stage: Stage, place: Box, fill: string, drawing: string | undefined): void {
  const { x, y, width } = place;

  stage.shape(rectangle(square(place), stage.style.corner), { fill, solid: true });

  const found = stage.symbol(
    drawing,
    { x, y, size: width * 0.72 },
    { line: stage.on(fill), shade: stage.style.sheet }
  );

  if (!found)
    stage.idle('hover', square(place), () =>
      stage.shape(oval(x, y, width * 0.15), { fill: stage.on(fill), solid: true })
    );
}

const RIGHT = '#17804a';

/** A tick for what holds, a cross for what does not, on a disc of its colour. */
function verdict(stage: Stage, good: boolean, at: Point, radius: number, progress: number): void {
  const fill = good ? RIGHT : WRONG;
  const line = stage.on(fill);
  const point = (x: number, y: number) => ({ x: at.x + x * radius, y: at.y + y * radius });
  const strokes = good
    ? [[point(-0.44, 0.02), point(-0.1, 0.36), point(0.46, -0.36)]]
    : [
        [point(-0.36, -0.36), point(0.36, 0.36)],
        [point(0.36, -0.36), point(-0.36, 0.36)]
      ];

  stage.shape(oval(at.x, at.y, radius), { fill, line, width: 5, solid: true, full: true });

  for (const [index, stroke] of strokes.entries())
    stage.line(stroke, progress * strokes.length - index, line, radius * 0.24);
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
    const room = stage.title(name, 180);
    const places = rows(inset(room, 26, 14), items.length, { gap: 0, tallest: 280 });
    const { height } = places[0]!;
    const radius = Math.min(58, height * 0.29);
    const texts = places.map((place) => inset(after(place, radius * 2 + 22), 0, 7));
    const type = matching(
      stage,
      items.map(({ text }, index) => [text, texts[index]!]),
      body(stage, 100)
    );

    stage.surface({ ...room, height: height * items.length + 28 }, stage.style.sheet, true);

    for (const [index, { text, good }] of items.entries()) {
      const place = places[index]!;

      if (index) divider(stage, place, place.y - place.height / 2, stage.style.sheet);

      stage.reveal(index, items.length, place, () => {
        const mark = square(start(place, radius * 2));

        // What is right nods along, what is wrong shakes its head.
        stage.idle(good ? 'rock' : 'tick', mark, () =>
          verdict(stage, good, mark, radius, stage.progress(index, items.length, 0.5))
        );
        stage.words(text, texts[index]!, { ...type, align: 'left', on: stage.style.sheet });
      });
    }
  }
});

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
    const places = rows(stage.title(name, 140), events.length, { gap: 18, tallest: 330 }).map(
      (place) => {
        const [date, event] = split(after(place, 62), 0.33, { gap: 14 });

        return { place, date, event };
      }
    );
    const dates = matching(
      stage,
      events.map(({ when }, index) => [when, inset(places[index]!.date, 22, 2)]),
      heading(stage, 110)
    );
    const type = matching(
      stage,
      events.map(({ what }, index) => [what, places[index]!.event]),
      body(stage, 100)
    );

    along(
      stage,
      places.map(({ date }) => date.y)
    );

    for (const [index, { when, what }] of events.entries()) {
      const { place, date, event } = places[index]!;
      const fill = stage.tint(stage.current(index, events.length) ? 1 : 0);
      const flag = start(date, widthOf(stage, [when, inset(date, 22, 2)], dates) + 44);

      waiting(stage, index, events.length, rectangle(flag, stage.style.corner));
      stage.reveal(index, events.length, { ...place, x: LINE }, () => {
        swelling(
          stage,
          index,
          events.length,
          { x: LINE, y: date.y },
          () => stage.shape(oval(LINE, date.y, 22), { fill, solid: true }),
          0.25
        );
        stage.surface(flag, fill, true);
        stage.words(when, inset(flag, 20, 2), { ...dates, on: fill });
        stage.words(what, event, { ...type, align: 'left', sits: 'top' });
      });
    }
  }
});

/** Where the line of a timeline runs down the frame. */
const LINE = 76;

/** The line through the dates. It runs on past the scene when the list does. */
function along(stage: Stage, dates: readonly number[]): void {
  const { first, total } = stage.moment;
  const drawn = stage.progress(0, 1, 1.4);
  const way = [
    { x: LINE, y: first ? dates[0]! - 46 : dates[0]! },
    { x: LINE, y: first + dates.length < total ? 1064 : dates.at(-1)! }
  ];

  stage.line(way, drawn, stage.ground.ink, 8);
  stage.travel(way, drawn, { colour: stage.ground.accent, radius: 13, seconds: 3.6 });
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
    const cards = rows(stage.title(name, 150), words.length, { gap: 26, tallest: 330 }).map(
      (place) => {
        const card = inset(place, 6, 0);
        const [front, back] = split(inset(card, 12), 0.4, { gap: 4 });

        return { card, front: inset(front, 14, 0), back };
      }
    );
    const names = matching(
      stage,
      words.map(({ word }, index) => [word, cards[index]!.front]),
      heading(stage, 110)
    );
    const meanings = matching(
      stage,
      words.map(({ meaning }, index) => [meaning, inset(cards[index]!.back, 14, 4)]),
      body(stage, 100)
    );

    for (const [index, { word, meaning }] of words.entries()) {
      const { card, front, back } = cards[index]!;
      const place = stage.moment.first + index;
      const fill = stage.tint(place);

      waiting(stage, index, words.length, rectangle(card, stage.style.corner));
      stage.reveal(index, words.length, card, () => {
        stage.zoom(card, 1, place % 2 ? 1.1 : -1.1);
        stage.surface(card, fill, true);
        stage.words(word, front, { ...names, align: 'left', on: fill });
        stage.surface(back, stage.style.sheet, true);
        stage.words(meaning, inset(back, 14, 4), {
          ...meanings,
          align: 'left',
          on: stage.style.sheet
        });
        traced(stage, index, words.length, card);
      });
    }
  }
});
