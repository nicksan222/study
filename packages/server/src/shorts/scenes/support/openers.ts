import { apart } from '../../drawing/support/canvas.ts';
import { inset } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { during, pop, settle, sway } from '../../drawing/support/motion.ts';
import { counted } from '../../drawing/support/numbers.ts';
import { at, burst, oval } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import { AREA, BOTTOM, TOP } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { hasSymbol } from './arranging.ts';
import { defineScene, requiredSymbol, symbol } from './define-scene.ts';
import { cross, questionMark } from './marks.ts';
import { aside, band, between, drawFloor, loud } from './room.ts';
import { measure } from './same-size.ts';

export const openers = {
  big_question: defineScene({
    use: 'to open with the question the short answers.',
    fields: { question: shown(70, 'The question, ending with a question mark.'), symbol },
    draw(stage: Stage, { question, symbol: drawing }) {
      const { time } = stage.moment;
      const fill = stage.tint(1);
      const asked = stage.display(question, between(TOP, 560), { size: loud(stage), sits: 'top' });
      const room = between(TOP + asked.height + 30, BOTTOM);
      const radius = Math.min(290, room.height / 2);
      const arriving = 0.6 + 0.4 * pop(time / 0.6);
      const rocking = 2 * Math.sin(time * 1.3);

      apart(stage.canvas, () => {
        stage.zoom(room, arriving, rocking);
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
      const [fill, behind] = [stage.tint(0), stage.tint(1)];
      const room = { ...AREA, height: 720 };
      const size = loud(stage);
      const { height } = measure(stage, claim, room, { size, display: true });
      // The bands fit the claim, but stay broad around a short one so that it is just as loud.
      const halfHeight = Math.max(210, height / 2 + 80);
      const halfHeightBehind = halfHeight + 26;
      const bobbing = 12 * stage.awake * sway(stage.moment.time, { every: 3.6 });

      apart(stage.canvas, () => {
        stage.canvas.translate(-aside(stage, 0), bobbing);
        band(stage, behind, AREA.y - halfHeightBehind, AREA.y + halfHeightBehind, 150);
      });
      apart(stage.canvas, () => {
        stage.canvas.translate(aside(stage, 0.08), 0);
        band(stage, fill, AREA.y - halfHeight, AREA.y + halfHeight, 90);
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
      const star = at(AREA.x, 420);
      const lowerRight = at(578, 650);

      numberOnStar(stage, number, star);

      if (hasSymbol(drawing)) smallDrawingOnDisc(stage, drawing, lowerRight);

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
      const struck = during(time, duration * 0.3, 0.45);
      const risen = settle(during(time, duration * 0.45, 0.5));

      drawMyth(stage, myth, struck);

      if (risen > 0) drawTruth(stage, truth, risen);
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
      if (!hasSymbol(drawing)) {
        wordsAlone(stage, name, note);

        return;
      }

      const noteTop = note ? BOTTOM - noteHeight(stage, note) : BOTTOM;
      const nameBottom = noteTop - 16;
      const nameTop = nameBottom - nameHeight(stage, name);

      drawingOnMat(stage, drawing, between(TOP, nameTop - 34));
      stage.display(name, between(nameTop, nameBottom), { sits: 'top' });

      if (note) stage.words(note, between(noteTop, BOTTOM), noteWords(stage));
    }
  })
};

/** The number counts up to its value on a star that pops up and keeps turning. */
function numberOnStar(stage: Stage, number: string, middle: Point): void {
  const { time } = stage.moment;
  const fill = stage.tint(1);
  const arriving = 0.6 + 0.4 * pop(time / 0.6);
  const turning = time * 3;
  const counting = 0.4 + 0.6 * settle(time / 1.1);

  apart(stage.canvas, () => {
    stage.zoom(middle, arriving, turning);
    stage.shape(burst(middle, 345, 295, 18), { fill, solid: true });
  });
  stage.display(
    counted(number, counting),
    { ...middle, width: 530, height: 270 },
    { on: fill, align: 'center', size: 250, settles: number }
  );
}

/** A drawing on a disc that pops up a moment after the star. */
function smallDrawingOnDisc(stage: Stage, drawing: string | undefined, middle: Point): void {
  const fill = stage.tint(0);

  apart(stage.canvas, () => {
    stage.zoom(middle, pop(during(stage.moment.time, 0.35, 0.5)));
    stage.shape(oval(middle.x, middle.y, 98), { fill, solid: true });
    stage.symbol(
      drawing,
      { ...middle, size: 134 },
      { line: stage.on(fill), shade: stage.style.sheet }
    );
  });
}

/** The belief on a sheet, which tips as a cross is put on its corner. */
function drawMyth(stage: Stage, myth: string, struck: number): void {
  const on = stage.style.sheet;
  const sheet = between(110, 470, 600);
  const corner = { x: 590, y: 480, width: 140, height: 140 };
  const written = { x: sheet.x, y: sheet.y - 12, width: 530, height: 290 };
  const tipping = -3 * settle(struck);

  apart(stage.canvas, () => {
    stage.zoom(sheet, 1, tipping);
    stage.surface(sheet, on, true);
    stage.words(myth, written, { size: 130, align: 'center', on });

    if (struck > 0)
      stage.idle('shake', corner, () => cross(stage, corner, 70 * pop(struck), struck));
  });
}

/** What is true, on a floor that comes up from below the frame as `risen` goes from 0 to 1. */
function drawTruth(stage: Stage, truth: string, risen: number): void {
  const fill = stage.tint(2);

  apart(stage.canvas, () => {
    stage.canvas.translate(0, 700 * (1 - risen));
    drawFloor(stage, fill, 575, 60);
    stage.display(truth, between(640, BOTTOM), { on: fill, size: loud(stage) });
  });
}

/** A drawing that pops up on a mat and rocks. */
function drawingOnMat(stage: Stage, drawing: string, mat: Box): void {
  const { time } = stage.moment;
  const fill = stage.tint(2);
  const place = { x: mat.x, y: mat.y, size: Math.min(mat.width, mat.height) * 0.86 };
  const arriving = 0.7 + 0.3 * pop(time / 0.6);
  const rocking = 2 * Math.sin(time);

  stage.surface(mat, fill);
  apart(stage.canvas, () => {
    stage.zoom(place, arriving, rocking);
    stage.symbol(drawing, place, { line: stage.on(fill), shade: stage.tint(1) });
  });
}

/** Without a drawing the words take its place, on a mat of their own in the middle. */
function wordsAlone(stage: Stage, name: string, note: string | undefined): void {
  const fill = stage.tint(0);
  const size = loud(stage);
  const room = inset({ ...AREA, height: 640 }, 36, 0);
  const { height } = measure(stage, name, room, { size, display: true });
  const gap = 40;
  const noteRoom = note ? noteHeight(stage, note, room.width) + gap : 0;
  const mat = { ...AREA, height: Math.max(420, height + noteRoom + 120) };
  const top = AREA.y - (height + noteRoom) / 2;
  const nameBottom = top + height;
  const rocking = 0.8 * stage.awake * sway(stage.moment.time, { every: 4 });

  apart(stage.canvas, () => {
    stage.zoom(mat, 1, rocking);
    stage.surface(mat, fill);
  });
  stage.display(name, between(top, nameBottom, room.width), { size, on: fill });

  if (note)
    stage.words(note, between(nameBottom + gap, nameBottom + noteRoom, room.width), {
      ...noteWords(stage),
      on: fill
    });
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
  measure(stage, note, { width, height: 230 }, noteWords(stage)).height;
