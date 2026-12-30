import { z } from 'zod';

import { drawPerson } from '../../drawing/person/support/person.ts';
import { apart, FRAME } from '../../drawing/support/canvas.ts';
import { inset } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { during, pop, sway } from '../../drawing/support/motion.ts';
import { at, burst, oval } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, spokenList, symbol, title } from './define-scene.ts';
import { quotationMark } from './marks.ts';
import { aside, band, between, LEFT, loud, measure, RIGHT, TOP } from './room.ts';
import { oneLineSize, sameSize } from './same-size.ts';
import { bubblesFor, drawBubble, voiced } from './speech.ts';
import type { Side } from './speech.ts';
import { hangingDoubt, risingBubbles, thoughtCloud } from './thoughts.ts';

/** Sheets reach a little past the area, because what is written on them keeps clear of the edge. */
const SHEET_WIDTH = 640;

/** The two of a dialogue. Each stands at a side and raises the hand nearest to the other. */
const speakers = {
  first: { who: 1, side: -1, hand: { right: 'raise' }, fill: ({ style }: Stage) => style.sheet },
  second: { who: 4, side: 1, hand: { left: 'raise' }, fill: (stage: Stage) => stage.tint(1) }
} as const;

type Speaker = keyof typeof speakers;

function drawSpeaker(stage: Stage, speaker: Speaker, voice: number): void {
  const { who, side, hand } = speakers[speaker];

  drawPerson(stage, AREA.x + side * 185, 985, {
    who,
    scale: 0.8,
    look: -side * 0.7,
    talking: voice,
    ...hand,
    held: voice
  });
}

/** One of two positions: a band with whoever holds it at one side, and its words at the other. */
interface Position {
  readonly who: number;
  readonly side: Side;
  readonly tint: number;
  /** How many seconds in it starts to slide in from its side. */
  readonly delay: number;
  readonly band: { readonly from: number; readonly to: number };
  /** The height of the bottom of the speaker's neck. */
  readonly neck: number;
  readonly words: Box;
}

const POSITION_WIDTH = 388;

const positions: readonly [Position, Position] = [
  {
    who: 0,
    side: -1,
    tint: 0,
    delay: 0,
    band: { from: 310, to: 720 },
    neck: 610,
    words: { ...between(338, 658, POSITION_WIDTH), x: RIGHT - POSITION_WIDTH / 2 }
  },
  {
    who: 3,
    side: 1,
    tint: 2,
    delay: 0.1,
    band: { from: 700, to: FRAME.height + 60 },
    neck: 970,
    words: { ...between(735, 1035, POSITION_WIDTH), x: LEFT + POSITION_WIDTH / 2 }
  }
];

function drawPosition(stage: Stage, index: 0 | 1, text: string, size: number): void {
  const { who, side, tint, delay, band: strip, neck, words } = positions[index];
  const fill = stage.tint(tint);

  apart(stage.canvas, () => {
    stage.canvas.translate(side * aside(stage, delay), 0);
    band(stage, fill, strip.from, strip.to, 50);
    drawPerson(stage, AREA.x + side * 210, neck, {
      who,
      scale: 0.8,
      look: -side * 0.8,
      talking: voiced(stage, index, 2)
    });
  });
  stage.reveal(index, 2, words, () => stage.words(text, words, { size, on: fill, align: 'left' }));
}

/** The room for the name under a quotation, to the right of a dash. */
const SIGNATURE = { width: 510, height: 130 };

/** The size for the name under a quotation, on one line if it can be, and the height it takes. */
function signatureOf(stage: Stage, source: string): { size: number; height: number } {
  const { family, scale } = stage.style.body;
  const wanted = { size: 76 * scale, least: 44 * scale, family };
  // `stage.words` and `measure` apply the scale of the lettering themselves.
  const size = oneLineSize(stage, [source], SIGNATURE, wanted) / scale;

  return { size, height: measure(stage, source, SIGNATURE, { size }).height };
}

function drawSignature(stage: Stage, source: string, y: number, size: number): void {
  const dash = [at(LEFT, y), at(130, y)];
  const name = { ...SIGNATURE, x: RIGHT - SIGNATURE.width / 2, y };

  stage.line(dash, during(stage.moment.time, 0.4, 0.5), stage.ground.accent, 10);
  stage.words(source, name, { size, align: 'left' });
}

/** A quotation mark on a disc, which pops up and then rocks. */
function quotationBadge(stage: Stage, middle: Point): void {
  const { time } = stage.moment;
  const fill = stage.tint(0);
  const rocking = 9 * stage.awake * sway(time, { every: 2.8 });

  apart(stage.canvas, () => {
    stage.zoom(middle, pop(time / 0.5), rocking);
    stage.shape(oval(middle.x, middle.y, 68), { fill, solid: true });
    quotationMark(stage, middle, 58, stage.on(fill));
  });
}

export const characters = {
  teacher: defineScene({
    use: 'to have someone explain one point at a board.',
    fields: { title, point: shown(80, 'The point, in plain words.'), symbol },
    draw(stage: Stage, { title: heading, point, symbol: drawing }) {
      const { sheet: on, align } = stage.style;
      const board = between(95, 661, SHEET_WIDTH);
      const written = { top: 135, bottom: 631, width: 560 };

      stage.surface(board, on, true);

      const { height } = stage.display(
        heading,
        between(written.top, written.top + 130, written.width),
        { size: 110, sits: 'top', on }
      );

      stage.words(point, between(written.top + 20 + height, written.bottom, written.width), {
        size: 100,
        align,
        on
      });

      const drawn = stage.symbol(drawing, { x: 565, y: 880, size: 235 }, { shade: stage.tint(1) });

      drawPerson(stage, drawn ? 195 : AREA.x, 975, {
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
      const cloud = between(95, 555, SHEET_WIDTH);
      const besideCloud = at(150, 560);
      const besideHead = at(215, 745);
      const doubt = { x: 590, y: 665, width: 110, height: 110 };

      risingBubbles(stage, besideHead, besideCloud, fill);
      thoughtCloud(stage, cloud, fill);
      stage.words(thought, inset(cloud, 100, 80), { size: 130, align: 'center', on: fill });
      drawPerson(stage, 370, 940, {
        who: stage.moment.index + 1,
        mood: 'puzzled',
        right: 'chin',
        look: -0.5
      });
      // The second of six parts, so it comes in early: about a tenth of the way through the scene.
      stage.reveal(1, 6, doubt, () => hangingDoubt(stage, doubt, doubt.height));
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
      const spoken = lines.map(({ speaker, text }, index) => ({
        text,
        speaker,
        side: speakers[speaker].side,
        voice: voiced(stage, index, lines.length)
      }));

      for (const speaker of ['first', 'second'] as const) {
        const own = spoken.filter((line) => line.speaker === speaker);

        drawSpeaker(stage, speaker, Math.max(0, ...own.map(({ voice }) => voice)));
      }

      const aboveHeads = between(TOP, 690, SHEET_WIDTH);
      const { size, boxes } = bubblesFor(stage, aboveHeads, spoken);

      for (const [index, { text, speaker, side, voice }] of spoken.entries()) {
        const box = boxes[index]!;
        const fill = speakers[speaker].fill(stage);

        stage.reveal(index, lines.length, box, () =>
          drawBubble(stage, text, box, { side, fill, size, voice })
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
      // Lower than the room there is: letters that filled it would leave a word or two on a line.
      const room = { width: POSITION_WIDTH, height: 230 };
      const size = sameSize(stage, [left, right], room, { size: 110 });

      stage.display(question, between(TOP, 270), { align: 'center' });
      // The second position is in front of the first, whose speaker stands behind it.
      drawPosition(stage, 0, left, size);
      drawPosition(stage, 1, right, size);
    }
  }),

  surprised_reaction: defineScene({
    use: 'right after something unexpected, to let it land.',
    fields: { reaction: shown(40, 'A few words of astonishment about the fact.') },
    draw(stage: Stage, { reaction }) {
      const { time } = stage.moment;
      const chest = at(AREA.x, 860);
      const turning = time * 5;

      apart(stage.canvas, () => {
        stage.zoom(chest, 0.5 + 0.5 * pop(time / 0.5), turning);
        stage.shape(burst(chest, 440, 310, 14), { fill: stage.tint(1), solid: true });
      });
      drawPerson(stage, AREA.x, 890, {
        who: stage.moment.index + 3,
        scale: 1.3,
        mood: 'surprised',
        left: 'heads',
        right: 'heads'
      });
      stage.display(reaction, between(TOP, 410, 620), { size: loud(stage), align: 'center' });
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
      const underTitle = stage.title(place, 170);
      const eventTop = underTitle.y - underTitle.height / 2;
      const drawn = stage.symbol(drawing, { x: 535, y: 810, size: 270 }, { shade: stage.tint(1) });

      stage.words(event, between(eventTop, 552), { size: 110, align: stage.style.align });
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
      const fill = stage.style.sheet;
      const room = { width: 550, height: 570 };
      const size = loud(stage) * 0.8;
      const words = measure(stage, quote, room, { size, display: true });
      const signature = signatureOf(stage, source);
      const gap = 40;
      const height = Math.max(400, words.height + 170);
      // A little below the middle, because the quotation mark sticks out at the top.
      const top = AREA.y - (height + gap + signature.height) / 2 + 25;
      const sheet = between(top, top + height, SHEET_WIDTH);

      stage.surface(sheet, fill, true);
      stage.display(quote, { ...room, x: sheet.x, y: sheet.y + 20 }, { on: fill, size });
      quotationBadge(stage, at(130, top));
      drawSignature(stage, source, top + height + gap + signature.height / 2, signature.size);
    }
  })
};
