import { apart, FRAME } from '../../drawing/support/canvas.ts';
import { during, pop, settle, sway } from '../../drawing/support/motion.ts';
import { counted } from '../../drawing/support/numbers.ts';
import { burst, inset, oval } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { findSymbol } from '../../drawing/support/symbols.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, requiredSymbol, symbol } from './define-scene.ts';
import { cross, questionMark } from './marks.ts';
import { band, ground, between, BOTTOM, loud, measure, TOP } from './room.ts';

export const openers = {
  big_question: defineScene({
    use: 'to open with the question the short answers.',
    fields: { question: shown(70, 'The question, ending with a question mark.'), symbol },
    draw(stage: Stage, { question, symbol: drawing }) {
      const { time } = stage.moment;
      const asked = stage.display(question, between(TOP, 560), { size: loud(stage), sits: 'top' });
      const room = between(TOP + asked.height + 30, BOTTOM);
      const radius = Math.min(290, room.height / 2);
      const fill = stage.tint(1);

      apart(stage.canvas, () => {
        stage.zoom(room, 0.6 + 0.4 * pop(time / 0.6), 2 * Math.sin(time * 1.3));
        stage.shape(oval(room.x, room.y, radius), { fill, solid: true });

        const drawn = stage.symbol(
          drawing,
          { x: room.x, y: room.y, size: radius * 1.3 },
          { line: stage.on(fill), shade: stage.style.sheet }
        );

        if (!drawn) questionMark(stage, room, radius * 1.25, stage.on(fill));
      });
    }
  }),

  bold_claim: defineScene({
    use: 'to open with a statement that makes the viewer want proof.',
    fields: { claim: shown(60, 'The claim, stated flatly.') },
    draw(stage: Stage, { claim }) {
      const { time } = stage.moment;
      const [fill, behind] = [stage.tint(0), stage.tint(1)];
      const room = { ...AREA, height: 720 };
      const size = loud(stage);
      const { height } = measure(stage, claim, room, { size, display: true });
      const half = Math.max(210, height / 2 + 80);
      const slide = (from: number) => FRAME.width * 1.1 * (1 - settle(during(time, from, 0.5)));

      // The band is as tall as the claim, so a short one is as loud as a long one.
      apart(stage.canvas, () => {
        stage.canvas.translate(-slide(0), 12 * stage.awake * sway(time, 3.6));
        band(stage, behind, AREA.y - half - 26, AREA.y + half + 26, 150);
      });
      apart(stage.canvas, () => {
        stage.canvas.translate(slide(0.08), 0);
        band(stage, fill, AREA.y - half, AREA.y + half, 90);
        stage.display(claim, room, { on: fill, size });
      });
    }
  }),

  surprising_number: defineScene({
    use: 'to open with one number from the material that is hard to believe.',
    fields: {
      number: shown(12, 'The number with its unit, such as "73%", "1 in 5" or "8.2 million".'),
      meaning: shown(60, 'What the number counts.'),
      symbol
    },
    draw(stage: Stage, { number, meaning, symbol: drawing }) {
      const { time } = stage.moment;
      const [fill, spot] = [stage.tint(1), stage.tint(0)];
      const centre = { x: 360, y: 420 };
      const corner = { x: 578, y: 650 };

      apart(stage.canvas, () => {
        stage.zoom(centre, 0.6 + 0.4 * pop(time / 0.6), time * 3);
        stage.shape(burst(centre, 345, 295, 18), { fill, solid: true });
      });
      stage.display(
        counted(number, 0.4 + 0.6 * settle(time / 1.1)),
        { ...centre, width: 530, height: 270 },
        { on: fill, align: 'center', size: 250, settles: number }
      );

      if (drawing && findSymbol(drawing))
        apart(stage.canvas, () => {
          stage.zoom(corner, pop(during(time, 0.35, 0.5)));
          stage.shape(oval(corner.x, corner.y, 98), { fill: spot, solid: true });
          stage.symbol(
            drawing,
            { ...corner, size: 134 },
            { line: stage.on(spot), shade: stage.style.sheet }
          );
        });

      stage.words(meaning, between(790, BOTTOM), { size: 120, align: 'center' });
    }
  }),

  common_myth: defineScene({
    use: 'to open with something people wrongly believe, and correct it.',
    fields: {
      myth: shown(60, 'The false belief, as people say it.'),
      truth: shown(60, 'What is true instead.')
    },
    draw(stage: Stage, { myth, truth }) {
      const { time, duration } = stage.moment;
      const sheet = { x: 360, y: 290, width: 600, height: 360 };
      const struckAt = { x: 590, y: 480 };
      const struck = during(time, duration * 0.3, 0.45);
      const right = settle(during(time, duration * 0.45, 0.5));
      const fill = stage.tint(2);

      apart(stage.canvas, () => {
        stage.zoom(sheet, 1, -3 * settle(struck));
        stage.surface(sheet, stage.style.sheet, true);
        stage.words(
          myth,
          { ...sheet, y: sheet.y - 12, width: 530, height: 290 },
          { size: 130, align: 'center', on: stage.style.sheet }
        );

        if (struck > 0)
          stage.idle('tick', { ...struckAt, width: 140, height: 140 }, () =>
            cross(stage, struckAt, 70 * pop(struck), struck)
          );
      });

      if (right <= 0) return;

      apart(stage.canvas, () => {
        stage.canvas.translate(0, 700 * (1 - right));
        ground(stage, fill, 575, 60);
        stage.display(truth, between(640, BOTTOM), { on: fill, size: loud(stage) });
      });
    }
  }),

  illustration: defineScene({
    use: 'to put one object at the centre of attention, with a few words about it.',
    fields: {
      symbol: requiredSymbol,
      name: shown(30, 'What it is, or the one thing to say about it.'),
      note: shown(70, 'A second line, when it helps.').optional()
    },
    draw(stage: Stage, { symbol: drawing, name, note }) {
      const { time } = stage.moment;
      const [fill, shade] = [stage.tint(2), stage.tint(1)];
      const noteTop = note ? BOTTOM - noteHeight(stage, note) : BOTTOM;

      if (findSymbol(drawing)) {
        const nameTop = noteTop - nameHeight(stage, name) - 16;
        const mat = between(TOP, nameTop - 34);
        const at = { x: mat.x, y: mat.y, size: Math.min(mat.width, mat.height) * 0.86 };

        stage.surface(mat, fill);
        apart(stage.canvas, () => {
          stage.zoom(at, 0.7 + 0.3 * pop(time / 0.6), 2 * Math.sin(time));
          stage.symbol(drawing, at, { line: stage.on(fill), shade });
        });
        stage.display(name, between(nameTop, noteTop - 16), { sits: 'top' });

        if (note) stage.words(note, between(noteTop, BOTTOM), noteWords(stage));
      } else wordsAlone(stage, name, note);
    }
  })
};

/** Without a drawing the words take its place, on a mat of their own in the middle. */
function wordsAlone(stage: Stage, name: string, note: string | undefined): void {
  const fill = stage.tint(0);
  const size = loud(stage);
  const room = inset({ ...AREA, height: 640 }, 36, 0);
  const under = note ? noteHeight(stage, note, room.width) + 40 : 0;
  const { height } = measure(stage, name, room, { size, display: true });
  const mat = { ...AREA, height: Math.max(420, height + under + 120) };
  const top = AREA.y - (height + under) / 2;
  const [named, noted] = [
    { ...between(top, top + height), width: room.width },
    { ...between(top + height + 40, top + height + under), width: room.width }
  ];

  apart(stage.canvas, () => {
    stage.zoom(mat, 1, 0.8 * stage.awake * sway(stage.moment.time, 4));
    stage.surface(mat, fill);
  });
  stage.display(name, named, { size, on: fill });

  if (note) stage.words(note, noted, { ...noteWords(stage), on: fill });
}

const nameHeight = (stage: Stage, name: string) =>
  measure(
    stage,
    name,
    { width: AREA.width, height: 210 },
    { size: stage.style.display.largest, display: true }
  ).height;

const noteWords = ({ style }: Stage) => ({ size: 64, align: style.align });

const noteHeight = (stage: Stage, note: string, width = AREA.width) =>
  measure(stage, note, { width, height: 230 }, { size: 64 }).height;
