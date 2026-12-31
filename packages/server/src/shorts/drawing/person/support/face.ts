import { clearer } from '../../support/canvas.ts';
import { eyelid } from '../../support/motion.ts';
import { at, bow, outlineFrom, oval, rectangle } from '../../support/outline.ts';
import type { Point } from '../../support/outline.ts';
import type { Stage } from '../../support/stage.ts';
import type { Look } from './cast.ts';
import { expressions } from './moods.ts';
import type { Bearing, Mood } from './moods.ts';

export const DARK = '#2b1a1c';

// Heights on the face, above the bottom of the neck.
const BROWS = -152;

const EYES = -120;

const MOUTH = -54;

/** How far each eye is from the middle of the face. */
const EYE_DISTANCE = 38;

interface Face extends Bearing {
  /** Tells people apart who are on the stage together, so they do not blink in step. */
  readonly seed: number;
  readonly mood: Mood;
  /** Which way they face: -1 is left, 1 is right. */
  readonly look: number;
  /** How far they are into saying something, from 0 to 1. */
  readonly talking: number;
}

export function drawFace(stage: Stage, person: Look, face: Face): void {
  const { canvas, moment, style, ground } = stage;
  const { mood, look, talking, glance, brows, wide, seed } = face;
  const dark = person.features ?? DARK;
  // Those who draw in light lines switch to dark ones where the skin is light.
  const colour = style.technique.lightLines ? clearer(person.skin, [ground.ink, dark]) : dark;
  // The face turns a little way after the eyes.
  const middle = look * 12 + glance.x * 0.5;
  const eyesOpen = eyelid(moment.time, seed) * wide;
  // The mouth opens and shuts about three times a second.
  const mouthOpen = talking * Math.abs(Math.sin(moment.time * 9));

  canvas.strokeStyle = colour;
  canvas.fillStyle = colour;
  canvas.lineCap = 'round';

  drawEye(stage, at(middle - EYE_DISTANCE + glance.x * 0.5, EYES + glance.y), mood, eyesOpen);
  drawBrow(stage, middle - EYE_DISTANCE, mood, brows.left);
  drawEye(stage, at(middle + EYE_DISTANCE + glance.x * 0.5, EYES + glance.y), mood, eyesOpen);
  drawBrow(stage, middle + EYE_DISTANCE, mood, brows.right);
  drawNose(stage, middle * 1.5, look < 0 ? -1 : 1);
  drawMouth(stage, middle, mood, mouthOpen);

  if (person.glasses) drawGlasses(stage, middle);
}

/** Strokes a line of the face. */
function line({ canvas }: Stage, width: number, outline: string): void {
  canvas.lineWidth = width;
  canvas.stroke(new Path2D(outline));
}

/** `open` is 0 for a shut eye and 1 for one as wide as the mood has it. */
function drawEye(stage: Stage, { x, y }: Point, mood: Mood, open: number): void {
  const { eyes } = expressions[mood];
  const shut = open < 0.3;

  if (shut) line(stage, 6, bow(at(x, y), 22, 0));
  else if (eyes === 'smiling') line(stage, 6, bow(at(x, EYES + 4), 26, -18));
  else stage.canvas.fill(new Path2D(oval(x, y, 7.5, eyes.tall * open)));
}

function drawBrow(stage: Stage, x: number, mood: Mood, raised: number): void {
  const { lift, slant } = expressions[mood].brows;
  const y = BROWS - lift - raised;

  line(
    stage,
    8,
    outlineFrom(at(x - 19, y - slant))
      .curve({ towards: at(x, y - 10), to: at(x + 19, y + slant) })
      .open()
  );
}

/** Seen a little from the side, with its tip where they face. */
function drawNose(stage: Stage, x: number, side: -1 | 1): void {
  const [bridge, tip, base] = [at(x, -112), at(x + side * 12, -90), at(x, -86)];

  line(stage, 5, outlineFrom(bridge).curve({ towards: tip, to: base }).open());
}

function drawMouth(stage: Stage, x: number, mood: Mood, open: number): void {
  const { mouth } = expressions[mood];

  if (open > 0.2 || mouth === 'agape')
    stage.canvas.fill(new Path2D(oval(x, MOUTH, 17, 7 + Math.max(open, 0.5) * 13)));
  else line(stage, 6, mouth(x));
}

function drawGlasses(stage: Stage, middle: number): void {
  for (const side of [-1, 1])
    line(stage, 5, rectangle({ x: middle + side * 40, y: EYES + 1, width: 62, height: 50 }, 20));

  const bridge = bow(at(middle, EYES - 3), 18, 0);

  line(stage, 5, bridge);
}
