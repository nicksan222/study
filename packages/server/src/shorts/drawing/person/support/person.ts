import { apart } from '../../support/canvas.ts';
import { ease, during, settle, sway } from '../../support/motion.ts';
import { at, outlineFrom, oval } from '../../support/outline.ts';
import type { Stage } from '../../support/stage.ts';
import { drawArm } from './arms.ts';
import type { ArmPose } from './arms.ts';
import { cast } from './cast.ts';
import type { Look } from './cast.ts';
import { drawFace } from './face.ts';
import type { Gesture } from './gestures.ts';
import { drawHair, hairStyles } from './hair.ts';
import { bearing } from './moods.ts';
import type { Bearing, Mood } from './moods.ts';

interface PersonOptions {
  /** Which member of the cast. */
  readonly who: number;
  readonly scale?: number;
  readonly mood?: Mood;
  /** What each hand does, as seen by the viewer. */
  readonly left?: Gesture;
  readonly right?: Gesture;
  /**
   * How far the hands have come from resting to their gestures, from 0 to 1, for someone who takes
   * one up later. Without it they swing into them as the scene opens.
   */
  readonly held?: number;
  /** Which way they face: -1 is left, 1 is right. */
  readonly look?: number;
  /** How far they are into saying something, from 0 to 1. */
  readonly talking?: number;
}

/** Someone at one moment. */
interface Pose extends Bearing, ArmPose {
  readonly mood: Mood;
  readonly look: number;
  readonly talking: number;
}

function poseOf({ moment: { time } }: Stage, options: PersonOptions): Pose {
  const { who, mood = 'happy', look = 0, talking = 0 } = options;
  const { held = settle(during(time, 0.25, 0.55)) } = options;
  const seed = who + 1;
  const awake = ease(during(time, 0.5, 0.9));
  const moved = bearing(mood, time, { seed, talking, awake });

  // The head leans a little to the side it faces.
  const tilt = moved.tilt + look * 0.05;

  return { ...moved, tilt, mood, look, talking, seed, awake, held };
}

/** The bottom of the figure, which stays where it is while the weight shifts above it. */
const WAIST = 520;

/**
 * Someone from the waist up, with the bottom of their neck at `x`, `y`. They breathe, blink, glance
 * about, move their mouth while they talk, and swing into a gesture and keep it alive instead of
 * holding it like a cut-out.
 */
export function drawPerson(stage: Stage, x: number, y: number, options: PersonOptions): void {
  const { canvas, moment } = stage;
  const { scale = 1, left = 'rest', right = 'rest' } = options;
  const person = cast[options.who % cast.length]!;
  const pose = poseOf(stage, options);
  const breath = 3 * Math.sin(moment.time * 2.4 + x);
  const lean = 0.013 * sway(moment.time, { every: 5.2, seed: pose.seed }) * pose.awake;

  apart(canvas, () => {
    canvas.translate(x, y + breath);
    canvas.scale(scale, scale);
    canvas.translate(0, WAIST - pose.bounce);
    canvas.rotate(lean);
    canvas.translate(0, -WAIST);
    stage.place({ kind: 'head', box: headOf(person) });
    drawBody(stage, person, pose);
    drawHead(stage, person, pose);
    drawArm(stage, person, pose, { side: -1, gesture: left });
    drawArm(stage, person, pose, { side: 1, gesture: right });
  });
}

/** The room a head takes with its hair, above the bottom of the neck. */
function headOf({ hair }: Look) {
  const { height } = hairStyles[hair];

  return { x: 0, y: -height / 2, width: 230, height };
}

/** From the waist up the side to the shoulder, and over it to the collar. */
const TORSO = outlineFrom(at(-150, WAIST))
  .line(at(-168, 150))
  .curve({ towards: at(-160, 62), to: at(-60, 40) })
  .mirrored()
  .closed();

/** From under the chin down to the collar, which it fills with a round neckline. */
const NECK = outlineFrom(at(-40, -50))
  .line(at(-44, 44))
  .mirrored({ towards: at(0, 98) })
  .closed();

function drawBody(stage: Stage, { skin, tint }: Look, { chest }: Pose): void {
  apart(stage.canvas, () => {
    // Out and up from the waist, by less than the sleeves cover at the shoulders.
    stage.zoom({ x: 0, y: WAIST }, 1 + 0.03 * chest);
    stage.shape(TORSO, { fill: stage.tint(tint), full: true });
  });
  stage.shape(NECK, { fill: skin, full: true });
}

/** From the temple past the cheek to the jaw, round the chin, and over the crown. */
const HEAD = outlineFrom(at(-92, -150))
  .curve({ towards: at(-96, -40), to: at(-44, -16) })
  .mirrored({ towards: at(0, 4) })
  .curve({ towards: at(88, -232), to: at(0, -232) })
  .curve({ towards: at(-88, -232), to: at(-92, -150) })
  .closed();

const EARS = [oval(-92, -118, 17, 24), oval(92, -118, 17, 24)];

function drawHead(stage: Stage, person: Look, pose: Pose): void {
  const hair = hairStyles[person.hair];

  apart(stage.canvas, () => {
    stage.canvas.translate(0, pose.nod);
    stage.canvas.rotate(pose.tilt);
    drawHair(stage, person.colour, hair.behind);

    for (const outline of [...EARS, HEAD]) stage.shape(outline, { fill: person.skin, full: true });

    drawFace(stage, person, pose);
    drawHair(stage, person.colour, hair.inFront);
  });
}
