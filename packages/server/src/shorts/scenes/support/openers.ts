import { FRAME } from '../../drawing/support/canvas.ts';
import { clamp, during, pop, settle } from '../../drawing/support/motion.ts';
import { burst, inset, oval, polygon, rectangle, split } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, symbol } from './define-scene.ts';

/** A sheet of colour across the lower part of the frame, with a slanted top edge. */
function slope(stage: Stage, fill: string, left: number, right: number): void {
  const { width, height } = FRAME;

  stage.shape(
    polygon([
      { x: -30, y: left },
      { x: width + 30, y: right },
      { x: width + 30, y: height + 30 },
      { x: -30, y: height + 30 }
    ]),
    { fill, solid: true }
  );
}

/** Counts up to the number inside a text such as "8.2 billion" or "1 in 5". */
function counted(text: string, progress: number): string {
  if (progress >= 1) return text;

  return text.replace(/\d[\d.,]*/, (number) => {
    const decimals = /[.,](\d{1,2})$/.exec(number)?.[1]?.length ?? 0;
    const digits = Number(number.replaceAll(/\D/g, ''));
    const now = String(Math.round(digits * progress)).padStart(decimals + 1, '0');

    return decimals ? `${now.slice(0, -decimals)}.${now.slice(-decimals)}` : now;
  });
}

export const openers = {
  big_question: defineScene({
    use: 'to open with the question the short answers.',
    fields: { question: shown(70, 'The question, ending with a question mark.'), symbol },
    draw(stage: Stage, { question, symbol: drawing }) {
      const [top, bottom] = split(AREA, 0.56, 20);
      const { time } = stage.moment;

      stage.display(question, top, { sits: 'top' });

      const at = { x: 430, y: bottom.y, size: 400 };

      stage.zoom(at, 1 + 0.02 * Math.sin(time * 2), 2 * Math.sin(time * 1.3));

      if (stage.symbol(drawing, at)) return;

      stage.shape(oval(at.x, at.y, 205), { fill: stage.tint(1), solid: true });
      stage.words(
        '?',
        { ...at, width: 340, height: 360 },
        {
          family: stage.style.display.family,
          size: 340,
          on: stage.tint(1),
          align: 'center'
        }
      );
    }
  }),

  bold_claim: defineScene({
    use: 'to open with a statement that makes the viewer want proof.',
    fields: { claim: shown(60, 'The claim, stated flatly.') },
    draw(stage: Stage, { claim }) {
      const fill = stage.tint(0);
      const arrived = settle(stage.moment.time / 0.5);

      slope(stage, fill, 420 + (1 - arrived) * 500, 250 + (1 - arrived) * 900);
      stage.display(
        claim,
        { x: 360, y: 700, width: 610, height: 700 },
        { on: fill, sits: 'bottom' }
      );
    }
  }),

  surprising_number: defineScene({
    use: 'to open with one number from the material that is hard to believe.',
    fields: {
      number: shown(12, 'The number with its unit, such as "73%", "1 in 5" or "8.2 million".'),
      meaning: shown(70, 'What the number counts.'),
      symbol
    },
    draw(stage: Stage, { number, meaning, symbol: drawing }) {
      const { time } = stage.moment;
      const fill = stage.tint(1);
      const centre = { x: 360, y: 430 };

      stage.canvas.save();
      stage.zoom(centre, 0.6 + 0.4 * pop(time / 0.6), time * 3);
      stage.shape(burst(centre, 330, 285, 18), { fill, solid: true });
      stage.canvas.restore();
      stage.display(
        counted(number, 0.4 + 0.6 * settle(time / 1.1)),
        { ...centre, width: 520, height: 260 },
        { on: fill, align: 'center', size: 230 }
      );

      const drawn = stage.symbol(drawing, { x: 150, y: 915, size: 190 }, { shade: stage.tint(0) });

      stage.words(
        meaning,
        drawn
          ? { x: 460, y: 915, width: 400, height: 250 }
          : { x: 360, y: 915, width: 600, height: 230 },
        { size: 62, align: drawn ? 'left' : 'center' }
      );
    }
  }),

  common_myth: defineScene({
    use: 'to open with something people wrongly believe, and correct it.',
    fields: {
      myth: shown(60, 'The false belief, as people say it.'),
      truth: shown(70, 'What is true instead.')
    },
    draw(stage: Stage, { myth, truth }) {
      const { time, duration } = stage.moment;
      const sheet = { x: 360, y: 300, width: 600, height: 320 };
      const struck = during(time, duration * 0.38, 0.45);
      const right = during(time, duration * 0.5, 0.5);

      stage.canvas.save();
      stage.zoom(sheet, 1, -3 * settle(struck));
      stage.card(myth, sheet, { size: 66, align: 'center' });
      stage.line(
        [
          { x: 95, y: 420 },
          { x: 625, y: 185 }
        ],
        struck,
        '#d5281b',
        16
      );
      stage.canvas.restore();

      if (right <= 0) return;

      const box = { x: 360, y: 780, width: 616, height: 480 };

      stage.canvas.save();
      stage.canvas.globalAlpha *= clamp(right * 2);
      stage.canvas.translate(0, 40 * (1 - settle(right)));
      stage.display(truth, box, { sits: 'middle' });
      stage.canvas.restore();
    }
  }),

  illustration: defineScene({
    use: 'to put one object at the centre of attention, with a few words about it.',
    fields: {
      symbol: symbol.unwrap(),
      name: shown(40, 'What it is, or the one thing to say about it.'),
      note: shown(80, 'A second line, when it helps.').optional()
    },
    draw(stage: Stage, { symbol: drawing, name, note }) {
      const { time } = stage.moment;
      const at = { x: 360, y: 390, size: 470 };
      const mat = rectangle({ x: 360, y: 400, width: 616, height: 540 }, stage.style.corner);

      stage.shape(mat, { fill: stage.tint(2) });
      stage.canvas.save();
      stage.zoom(at, 0.7 + 0.3 * pop(time / 0.6), 2 * Math.sin(time));
      stage.symbol(drawing, at, { line: stage.on(stage.tint(2)), shade: stage.tint(1) });
      stage.canvas.restore();

      const under = { x: 360, y: 875, width: 616, height: 340 };
      const [upper, lower] = split(under, note ? 0.52 : 1, note ? 16 : 0);

      stage.display(name, upper, { size: 92, sits: note ? 'bottom' : 'middle' });

      if (note)
        stage.words(note, inset(lower, 0), { size: 46, align: stage.style.align, sits: 'top' });
    }
  })
};
