import { z } from 'zod';

import { clamp, pop } from '../../drawing/support/motion.ts';
import { inset, oval, rows, split } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { AREA } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, spokenList, symbol } from './define-scene.ts';

const THINKING = 3;

/** The seconds left to think, as a number and a shrinking line, then a tick. */
function countdown(stage: Stage, left: number): void {
  const known = left <= 0;

  stage.shape(oval(604, 178, 64), { fill: stage.tint(1), solid: true });
  stage.words(
    known ? '✓' : String(Math.ceil(Math.min(THINKING, left))),
    { x: 604, y: 178, width: 100, height: 90 },
    {
      size: 72,
      align: 'center',
      on: stage.tint(1),
      family: known ? 'Study Sans' : 'Study Grotesque'
    }
  );

  if (known || left >= THINKING) return;

  stage.line(
    [
      { x: 52, y: 1062 },
      { x: 52 + (616 * left) / THINKING, y: 1062 }
    ],
    1,
    stage.ground.accent,
    12
  );
}

export const endings = {
  quick_quiz: defineScene({
    use: 'to check what the viewer remembers, leaving a moment to answer.',
    pause: THINKING + 1.5,
    fields: {
      question: shown(90, 'The question.'),
      options: z.array(shown(36, 'A possible answer.')).min(2).max(4),
      answer: z.number().int().min(1).max(4).describe('Which option is right, counted from 1.')
    },
    draw(stage: Stage, { question, options, answer }) {
      const [head, body] = split(AREA, 0.36, 30);
      const places = rows(body, options.length, 20, 150);
      const { time, duration } = stage.moment;
      const revealed = duration - 1.5;
      const known = time >= revealed;

      stage.display(question, { ...head, width: 480, x: 292 }, { size: 86, align: 'left' });
      countdown(stage, revealed - time);

      for (const [index, option] of options.entries()) {
        const right = known && index + 1 === answer;
        const box = places[index]!;

        stage.canvas.save();
        stage.canvas.globalAlpha *= known && !right ? 0.35 : clamp((time - 0.15 * index) * 5 + 0.2);

        if (right) stage.zoom(box, 1 + 0.05 * pop((time - revealed) / 0.4));

        stage.card(option, box, {
          size: 52,
          align: 'left',
          fill: right ? '#2fae66' : stage.style.sheet
        });
        stage.canvas.restore();
      }
    }
  }),

  memory_trick: defineScene({
    use: 'to give an acronym or a phrase whose letters stand for things to remember.',
    fields: {
      phrase: shown(40, 'The acronym or phrase.'),
      letters: spokenList(
        { letter: shown(3, 'The letter.'), stands_for: shown(36, 'What it stands for.') },
        'What each letter stands for.'
      )
    },
    list: { field: 'letters', most: 7 },
    draw(stage: Stage, { phrase, letters }) {
      const places = rows(stage.title(phrase, 190), letters.length, 12, 140);

      for (const [index, { letter, stands_for }] of letters.entries()) {
        const box = places[index]!;
        const [side, rest] = split(box, 0.2, 24, 'across');
        const fill = stage.tint(index);

        stage.reveal(index, letters.length, box, () => {
          stage.surface(side, fill, true);
          stage.words(letter, inset(side, 10, 4), {
            family: stage.style.display.family,
            size: 84,
            align: 'center',
            on: fill
          });
          stage.words(stands_for, rest, { size: 48, align: 'left' });
        });
      }
    }
  }),

  takeaway: defineScene({
    use: 'to end on the one thing to remember.',
    fields: { takeaway: shown(80, 'The thing to remember, in one sentence.'), symbol },
    draw(stage: Stage, { takeaway, symbol: drawing }) {
      const { time } = stage.moment;
      const at = { x: 360, y: 285, size: 330 };

      stage.canvas.save();
      stage.zoom(at, 0.8 + 0.2 * pop(time / 0.6), -4);

      const drawn = stage.symbol(drawing, at, { shade: stage.tint(1) });

      stage.canvas.restore();
      stage.display(takeaway, drawn ? { ...AREA, y: 760, height: 540 } : AREA, { sits: 'middle' });
    }
  })
};
