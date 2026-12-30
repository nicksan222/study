import { z } from 'zod';

import { drawPerson } from '../../drawing/person/support/person.ts';
import { apart, FRAME } from '../../drawing/support/canvas.ts';
import { inset } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { during, ease, loop, pop, sway } from '../../drawing/support/motion.ts';
import { burst, oval, polygon } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, spokenList, symbol, title } from './define-scene.ts';
import { questionMark, quotationMark } from './marks.ts';
import { aside, band, between, loud, measure, TOP } from './room.ts';
import { oneLineSize, sameSize } from './same-size.ts';

const PADDING = { across: 38, down: 32 };

/** The room above the heads of the two who talk. */
const TALK = { top: TOP, bottom: 690, gap: 44 };

/** Bubbles that fit what is said in them, one under the other. */
function bubblesFor(stage: Stage, lines: readonly { readonly text: string }[]) {
  const tall = (TALK.bottom - TALK.top - TALK.gap * (lines.length - 1)) / lines.length;
  const room = { width: 520, height: tall - PADDING.down * 2 };
  const texts = lines.map(({ text }) => text);
  const size = sameSize(stage, texts, room, { size: 130 });
  const sets = texts.map((text) => measure(stage, text, room, { size }));
  const heights = sets.map(({ height }) => height + PADDING.down * 2);
  const spare = tall * lines.length - heights.reduce((sum, height) => sum + height, 0);
  let top = TALK.top + spare / 2;

  const boxes = sets.map(({ width }, index): Omit<Box, 'x'> => {
    const height = heights[index]!;
    const y = top + height / 2;

    top += height + TALK.gap;

    return { y, height, width: Math.max(200, width + PADDING.across * 2 + 4) };
  });

  return { size, boxes };
}

/** How far a part of what is said is being spoken, from 0 to 1, with a soft start and end. */
function voiced(stage: Stage, index: number, count: number): number {
  const { time } = stage.moment;
  const over = index + 1 < count ? during(time, stage.cue(index + 1, count), 0.4) : 0;

  return ease(during(time, stage.cue(index, count), 0.4)) * ease(1 - over);
}

/** Words someone says, on a surface with a tail on the side they stand on, which wags with them. */
function bubble(
  stage: Stage,
  text: string,
  box: Box,
  { tail, fill, size, voice }: { tail: number; fill: string; size: number; voice: number }
): void {
  const root = box.x + tail;
  const edge = box.y + box.height / 2 - 6;

  apart(stage.canvas, () => {
    stage.zoom({ x: root, y: edge }, 1, 14 * voice * sway(stage.moment.time, { every: 0.9 }));
    stage.shape(
      polygon([
        { x: root - 26, y: edge },
        { x: root + Math.sign(tail) * 34, y: edge + 34 },
        { x: root + 26, y: edge }
      ]),
      { fill, solid: true }
    );
  });
  stage.surface(box, fill, true);
  stage.words(text, inset(box, PADDING.across, PADDING.down), { on: fill, size, align: 'left' });
}

/** The outline of a cloud that fills a box, as arcs that bulge out between points on an oval. */
function cloudIn({ x, y, width, height }: Box): string {
  const puffs = 11;
  const [across, down] = [width / 2 - 34, height / 2 - 34];
  const at = (puff: number) => {
    const angle = (puff / puffs) * Math.PI * 2 - 0.3;

    return `${x + Math.cos(angle) * across} ${y + Math.sin(angle) * down}`;
  };
  const arcs = Array.from({ length: puffs }, (_, puff) => `A88 80 0 0 1 ${at(puff + 1)}`);

  return `M${at(0)}${arcs.join('')}Z`;
}

/** A cloud that breathes: it widens as it sinks and narrows as it rises. */
function thoughtCloud(stage: Stage, cloud: Box, fill: string): void {
  const breath = 0.025 * stage.awake * sway(stage.moment.time, { every: 3.2 });

  apart(stage.canvas, () => {
    stage.canvas.translate(cloud.x, cloud.y);
    stage.canvas.scale(1 + breath, 1 - 1.2 * breath);
    stage.canvas.translate(-cloud.x, -cloud.y);
    stage.shape(cloudIn(cloud), { fill, solid: true });
  });
}

/** The bubbles that rise from a head into its thought, growing on the way, one after the other. */
function risingBubbles(stage: Stage, from: Point, to: Point, fill: string): void {
  const count = 3;

  for (let index = 0; index < count; index++) {
    const way = loop(stage.moment.time / 4.2 + index / count, { every: 1 });
    const grown = (0.4 + 0.6 * way) * ease(way / 0.15) * ease((1 - way) / 0.12);

    apart(stage.canvas, () => {
      stage.canvas.translate(
        from.x + (to.x - from.x) * way + 14 * Math.sin(way * Math.PI * 2),
        from.y + (to.y - from.y) * way
      );
      stage.canvas.scale(grown, grown);
      stage.shape(oval(0, 0, 32), { fill, solid: true });
    });
  }
}

/** A question mark that hangs in the air beside someone, bobbing and tilting. */
function hangingDoubt(stage: Stage, at: Point): void {
  const { time } = stage.moment;

  apart(stage.canvas, () => {
    stage.canvas.translate(0, 9 * stage.awake * sway(time, { every: 3.4 }));
    stage.zoom(at, 1, 8 + 9 * stage.awake * sway(time, { every: 2.6, seed: 1 }));
    questionMark(stage, at, 110, stage.ground.accent);
  });
}

export const characters = {
  teacher: defineScene({
    use: 'to have someone explain one point at a board.',
    fields: { title, point: shown(80, 'The point, in plain words.'), symbol },
    draw(stage: Stage, { title: heading, point, symbol: drawing }) {
      const on = stage.style.sheet;
      const board = { x: 360, y: 378, width: 640, height: 566 };
      const { align } = stage.style;

      stage.surface(board, on, true);

      const { height } = stage.display(
        heading,
        { x: 360, y: 200, width: 560, height: 130 },
        { size: 110, sits: 'top', on }
      );

      stage.words(point, { ...between(155 + height, 631), width: 560 }, { size: 100, align, on });

      const drawn = stage.symbol(drawing, { x: 565, y: 880, size: 235 }, { shade: stage.tint(1) });

      drawPerson(stage, drawn ? 195 : 360, 975, {
        who: stage.moment.index,
        scale: 0.92,
        right: 'raise',
        look: 0.6,
        talking: 1
      });
    }
  }),

  puzzled_student: defineScene({
    use: 'to voice the doubt a student has at this point.',
    fields: { thought: shown(70, 'What they wonder, in their words.') },
    draw(stage: Stage, { thought }) {
      const fill = stage.style.sheet;
      const cloud = { x: 360, y: 325, width: 640, height: 460 };
      const doubt = { x: 590, y: 665, width: 110, height: 110 };

      risingBubbles(stage, { x: 215, y: 745 }, { x: 150, y: 560 }, fill);
      thoughtCloud(stage, cloud, fill);
      stage.words(thought, inset(cloud, 100, 80), { size: 130, align: 'center', on: fill });
      drawPerson(stage, 370, 940, {
        who: stage.moment.index + 1,
        mood: 'puzzled',
        right: 'chin',
        look: -0.5
      });
      stage.reveal(1, 6, doubt, () => hangingDoubt(stage, doubt));
    }
  }),

  dialogue: defineScene({
    use: 'to let two people work something out by talking, for as long as it takes.',
    fields: {
      lines: spokenList(
        {
          speaker: z.enum(['first', 'second']).describe('Which of the two says it.'),
          text: shown(60, 'What they say.')
        },
        'What the two say, in order.'
      )
    },
    list: {
      field: 'lines',
      most: 2,
      read: ({ text }) => [text]
    },
    draw(stage: Stage, { lines }) {
      const voices = lines.map((_, index) => voiced(stage, index, lines.length));

      for (const [index, side] of (['first', 'second'] as const).entries()) {
        const voice = Math.max(0, ...voices.filter((_, at) => lines[at]!.speaker === side));

        drawPerson(stage, index ? 545 : 175, 985, {
          who: index * 3 + 1,
          scale: 0.8,
          look: index ? -0.7 : 0.7,
          talking: voice,
          [index ? 'left' : 'right']: 'raise',
          held: voice
        });
      }

      const { size, boxes } = bubblesFor(stage, lines);

      for (const [index, { speaker: side, text }] of lines.entries()) {
        const box = boxes[index]!;
        const outer = side === 'first' ? -1 : 1;
        const place = { ...box, x: 360 + outer * (320 - box.width / 2) };

        stage.reveal(index, lines.length, place, () =>
          bubble(stage, text, place, {
            tail: outer * (place.width / 2 - 60),
            fill: side === 'first' ? stage.style.sheet : stage.tint(1),
            size,
            voice: voices[index]!
          })
        );
      }
    }
  }),

  debate: defineScene({
    use: 'to set two opposing positions against each other.',
    fields: {
      question: shown(50, 'What they disagree about.'),
      left: shown(48, 'One position.'),
      right: shown(48, 'The other position.')
    },
    draw(stage: Stage, { question, left, right }) {
      const [near, far] = [stage.tint(0), stage.tint(2)];
      const first = { x: 474, y: 498, width: 388, height: 320 };
      const second = { x: 246, y: 885, width: 388, height: 300 };
      // Less than the height there is, or a position is set in many lines of a word or two.
      const size = sameSize(stage, [left, right], { ...second, height: 230 }, { size: 110 });

      stage.display(question, between(TOP, 270), { align: 'center' });

      // The second position is in front of the first, whose speaker stands behind it.
      apart(stage.canvas, () => {
        stage.canvas.translate(-aside(stage, 0), 0);
        band(stage, near, 310, 720, 50);
        drawPerson(stage, 150, 610, {
          who: 0,
          scale: 0.8,
          look: 0.8,
          talking: voiced(stage, 0, 2)
        });
      });
      stage.reveal(0, 2, first, () => stage.words(left, first, { size, on: near, align: 'left' }));
      apart(stage.canvas, () => {
        stage.canvas.translate(aside(stage, 0.1), 0);
        band(stage, far, 700, FRAME.height + 60, 50);
        drawPerson(stage, 570, 970, {
          who: 3,
          scale: 0.8,
          look: -0.8,
          talking: voiced(stage, 1, 2)
        });
      });
      stage.reveal(1, 2, second, () =>
        stage.words(right, second, { size, on: far, align: 'left' })
      );
    }
  }),

  surprised_reaction: defineScene({
    use: 'right after something unexpected, to let it land.',
    fields: { reaction: shown(40, 'A few words of astonishment about the fact.') },
    draw(stage: Stage, { reaction }) {
      const { time } = stage.moment;
      const centre = { x: 360, y: 860 };

      apart(stage.canvas, () => {
        stage.zoom(centre, 0.5 + 0.5 * pop(time / 0.5), time * 5);
        stage.shape(burst(centre, 440, 310, 14), { fill: stage.tint(1), solid: true });
      });
      drawPerson(stage, 360, 890, {
        who: stage.moment.index + 3,
        scale: 1.3,
        mood: 'surprised',
        left: 'heads',
        right: 'heads'
      });
      stage.display(
        reaction,
        { x: 360, y: 255, width: 620, height: 310 },
        {
          size: loud(stage),
          align: 'center'
        }
      );
    }
  }),

  storyteller: defineScene({
    use: 'to set the scene of a story: who, where and when.',
    fields: {
      place: shown(30, 'Where and when, such as "Rome, 44 BC".'),
      event: shown(70, 'What happens.'),
      symbol
    },
    draw(stage: Stage, { place, event, symbol: drawing }) {
      const under = stage.title(place, 170);
      const drawn = stage.symbol(drawing, { x: 535, y: 810, size: 270 }, { shade: stage.tint(1) });

      stage.words(event, between(under.y - under.height / 2, 552), {
        size: 110,
        align: stage.style.align
      });
      drawPerson(stage, drawn ? 190 : 330, 890, {
        who: stage.moment.index + 4,
        scale: drawn ? 1 : 0.9,
        look: 0.6,
        right: 'open',
        talking: 1
      });
    }
  }),

  expert_quote: defineScene({
    use: 'to give the exact words of a person or a text in the material.',
    fields: {
      quote: shown(150, 'The words, exactly as they are in the material.'),
      source: shown(40, 'Who wrote or said them.')
    },
    draw(stage: Stage, { quote, source }) {
      const { time } = stage.moment;
      const [fill, accent] = [stage.style.sheet, stage.tint(0)];
      const room = { width: 550, height: 570 };
      const size = loud(stage) * 0.8;
      const words = measure(stage, quote, room, { size, display: true });
      const { family, scale } = stage.style.body;
      const by = { width: 510, height: 130 };
      const wanted = { size: 76 * scale, least: 44 * scale, family };
      const signed = oneLineSize(stage, [source], by, wanted) / scale;
      const named = measure(stage, source, by, { size: signed });
      const card = { x: 360, width: 640, height: Math.max(400, words.height + 170) };
      const top = AREA.y - (card.height + 40 + named.height) / 2 + 25;
      const sheet = { ...card, y: top + card.height / 2 };
      const line = top + card.height + 40 + named.height / 2;

      stage.surface(sheet, fill, true);
      stage.display(quote, { ...sheet, ...room, y: sheet.y + 20 }, { on: fill, size });

      const mark = { x: 130, y: top };

      apart(stage.canvas, () => {
        stage.zoom(mark, pop(time / 0.5), 9 * stage.awake * sway(time, { every: 2.8 }));
        stage.shape(oval(mark.x, mark.y, 68), { fill: accent, solid: true });
        quotationMark(stage, mark, 58, stage.on(accent));
      });
      stage.line(
        [
          { x: 52, y: line },
          { x: 130, y: line }
        ],
        during(time, 0.4, 0.5),
        stage.ground.accent,
        10
      );
      stage.words(source, { x: 413, y: line, ...by }, { size: signed, align: 'left' });
    }
  })
};
