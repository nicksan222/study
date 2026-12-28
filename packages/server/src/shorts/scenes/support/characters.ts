import { z } from 'zod';

import { FRAME } from '../../drawing/support/canvas.ts';
import { during, pop, settle } from '../../drawing/support/motion.ts';
import { burst, inset, oval, polygon, rows } from '../../drawing/support/outline.ts';
import type { Box, Point } from '../../drawing/support/outline.ts';
import { drawPerson } from '../../drawing/support/person.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage, WordOptions } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, spokenList, symbol, title } from './define-scene.ts';

/** Words someone says, on a surface with a tail that points at them. */
function bubble(
  stage: Stage,
  text: string,
  box: Box,
  { towards, fill = stage.style.sheet, ...words }: WordOptions & { towards: Point; fill?: string }
): void {
  const edge = towards.y > box.y ? box.y + box.height / 2 - 6 : box.y - box.height / 2 + 6;
  const root = Math.min(
    Math.max(towards.x, box.x - box.width / 2 + 70),
    box.x + box.width / 2 - 70
  );

  stage.shape(polygon([{ x: root - 28, y: edge }, towards, { x: root + 28, y: edge }]), {
    fill,
    solid: true
  });
  stage.surface(box, fill, true);
  stage.words(text, inset(box, 28, 16), { on: fill, ...words });
}

export const characters = {
  teacher: defineScene({
    use: 'to have someone explain one point at a board.',
    fields: { title, point: shown(100, 'The point, in plain words.'), symbol },
    draw(stage: Stage, { title: heading, point, symbol: drawing }) {
      const board = { x: 360, y: 385, width: 640, height: 570 };

      stage.surface(board);
      stage.display(
        heading,
        { x: 360, y: 200, width: 560, height: 140 },
        { size: 72, on: stage.style.sheet }
      );

      const drawn = stage.symbol(
        drawing,
        { x: 540, y: 420, size: 200 },
        { line: stage.on(stage.style.sheet), shade: stage.tint(1) }
      );

      stage.words(
        point,
        drawn
          ? { x: 260, y: 445, width: 350, height: 320 }
          : { x: 360, y: 445, width: 560, height: 320 },
        { size: 54, align: 'left', on: stage.style.sheet }
      );
      drawPerson(stage, 215, 975, {
        who: stage.moment.index,
        scale: 0.92,
        right: 'point',
        look: 0.6,
        talking: true
      });
    }
  }),

  puzzled_student: defineScene({
    use: 'to voice the doubt a student has at this point.',
    fields: { thought: shown(90, 'What they wonder, in their words.') },
    draw(stage: Stage, { thought }) {
      const fill = stage.style.sheet;
      const cloud = { x: 380, y: 285, width: 610, height: 390 };

      for (const [index, at] of [
        { x: 165, y: 585, size: 17 },
        { x: 190, y: 525, size: 30 }
      ].entries())
        stage.reveal(index, 6, { ...at, width: 60, height: 60 }, () =>
          stage.shape(oval(at.x, at.y, at.size), { fill, solid: true })
        );

      stage.shape(oval(cloud.x, cloud.y, cloud.width / 2, cloud.height / 2), { fill, solid: true });
      stage.words(thought, inset(cloud, 90, 70), { size: 60, align: 'center', on: fill });
      drawPerson(stage, 400, 870, {
        who: stage.moment.index + 1,
        scale: 1.12,
        mood: 'puzzled',
        right: 'chin',
        look: 0.5
      });
    }
  }),

  dialogue: defineScene({
    use: 'to let two people work something out by talking, for as long as it takes.',
    fields: {
      lines: spokenList(
        {
          speaker: z.enum(['first', 'second']).describe('Which of the two says it.'),
          text: shown(90, 'What they say.')
        },
        'What the two say, in order.'
      )
    },
    list: { field: 'lines', most: 3 },
    draw(stage: Stage, { lines }) {
      const talking = lines.findIndex((_, index) => stage.current(index, lines.length));
      const speaker = lines[talking]?.speaker;
      const heads = { first: 185, second: 535 };

      for (const [index, side] of (['first', 'second'] as const).entries())
        drawPerson(stage, heads[side], 960, {
          who: index * 3 + 1,
          scale: 0.86,
          look: index ? -0.7 : 0.7,
          talking: speaker === side,
          mood: speaker === side ? 'happy' : 'proud',
          [index ? 'left' : 'right']: speaker === side ? 'open' : 'rest'
        });

      const places = rows({ x: 360, y: 380, width: 630, height: 610 }, lines.length, 22, 230);

      for (const [index, { speaker: side, text }] of lines.entries()) {
        const place = places[index]!;
        const box = { ...place, x: side === 'first' ? 320 : 400, width: 550 };
        const tail = index === lines.length - 1 ? 60 : 20;

        stage.reveal(index, lines.length, box, () =>
          bubble(stage, text, box, {
            towards: { x: side === 'first' ? 150 : 570, y: box.y + box.height / 2 + tail },
            fill: side === 'first' ? stage.style.sheet : stage.tint(1),
            size: 48,
            align: 'left'
          })
        );
      }
    }
  }),

  debate: defineScene({
    use: 'to set two opposing positions against each other.',
    fields: {
      question: shown(50, 'What they disagree about.'),
      left: shown(60, 'One position.'),
      right: shown(60, 'The other position.')
    },
    draw(stage: Stage, { question, left, right }) {
      const { width, height } = FRAME;
      const [near, far] = [stage.tint(0), stage.tint(2)];
      const arrived = settle(stage.moment.time / 0.5);
      const gap = 14;

      stage.shape(
        polygon([
          { x: -30, y: 330 },
          { x: 380 * arrived - gap, y: 330 },
          { x: 330 * arrived - gap, y: height + 30 },
          { x: -30, y: height + 30 }
        ]),
        { fill: near }
      );
      stage.shape(
        polygon([
          { x: width + 30, y: 330 },
          { x: width - 340 * arrived + gap, y: 330 },
          { x: width - 390 * arrived + gap, y: height + 30 },
          { x: width + 30, y: height + 30 }
        ]),
        { fill: far }
      );
      stage.display(
        question,
        { x: 360, y: 205, width: 616, height: 210 },
        { size: 84, align: 'center' }
      );
      stage.reveal(0, 2, { x: 185, y: 510, width: 310, height: 320 }, () =>
        stage.words(
          left,
          { x: 185, y: 510, width: 310, height: 320 },
          { size: 56, on: near, align: 'left' }
        )
      );
      stage.reveal(1, 2, { x: 552, y: 510, width: 300, height: 320 }, () =>
        stage.words(
          right,
          { x: 552, y: 510, width: 300, height: 320 },
          { size: 56, on: far, align: 'left' }
        )
      );
      drawPerson(stage, 180, 930, {
        who: 2,
        scale: 0.85,
        look: 0.8,
        right: 'open',
        talking: stage.current(0, 2)
      });
      drawPerson(stage, 545, 930, {
        who: 5,
        scale: 0.85,
        look: -0.8,
        left: 'raise',
        talking: stage.current(1, 2)
      });
    }
  }),

  surprised_reaction: defineScene({
    use: 'right after something unexpected, to let it land.',
    fields: { reaction: shown(40, 'A few words of astonishment about the fact.') },
    draw(stage: Stage, { reaction }) {
      const { time } = stage.moment;
      const centre = { x: 360, y: 860 };

      stage.canvas.save();
      stage.zoom(centre, 0.5 + 0.5 * pop(time / 0.5), time * 5);
      stage.shape(burst(centre, 440, 310, 14), { fill: stage.tint(1), solid: true });
      stage.canvas.restore();
      drawPerson(stage, 360, 890, {
        who: stage.moment.index + 3,
        scale: 1.3,
        mood: 'surprised',
        left: 'heads',
        right: 'heads'
      });
      stage.display(reaction, { x: 360, y: 255, width: 620, height: 310 }, { align: 'center' });
    }
  }),

  storyteller: defineScene({
    use: 'to set the scene of a story: who, where and when.',
    fields: {
      place: shown(30, 'Where and when, such as "Rome, 44 BC".'),
      event: shown(100, 'What happens.'),
      symbol
    },
    draw(stage: Stage, { place, event, symbol: drawing }) {
      const under = stage.title(place, 200);
      const drawn = stage.symbol(drawing, { x: 520, y: 740, size: 300 }, { shade: stage.tint(1) });

      stage.words(
        event,
        { ...under, y: under.y - under.height / 2 + 130, height: 260 },
        { size: 56, sits: 'top', align: stage.style.align }
      );
      drawPerson(stage, drawn ? 205 : 360, 830, {
        who: stage.moment.index + 4,
        scale: 1.1,
        look: 0.6,
        right: 'open',
        talking: true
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
      const accent = stage.tint(0);

      stage.words(
        '“',
        { x: 150, y: 270, width: 240, height: 340 },
        {
          family: stage.style.display.family,
          size: 330,
          colour: stage.ground.accent,
          align: 'left'
        }
      );
      stage.display(
        quote,
        { ...AREA, y: 590, height: 560 },
        { size: 82, align: 'left', sits: 'top' }
      );
      stage.line(
        [
          { x: 60, y: 940 },
          { x: 180, y: 940 }
        ],
        during(stage.moment.time, 0.4, 0.5),
        accent,
        10
      );
      stage.words(source, { x: 440, y: 940, width: 450, height: 120 }, { size: 46, align: 'left' });
    }
  })
};
