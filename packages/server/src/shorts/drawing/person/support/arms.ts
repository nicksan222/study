import { apart } from '../../support/canvas.ts';
import { at, outlineFrom, oval, rectangle } from '../../support/outline.ts';
import type { Point } from '../../support/outline.ts';
import type { Stage } from '../../support/stage.ts';
import type { Look } from './cast.ts';
import { DARK } from './face.ts';
import { gestures } from './gestures.ts';
import type { Gesture } from './gestures.ts';

export interface Arm {
  /** Seen by the viewer: -1 is the arm on the left, 1 the one on the right. */
  readonly side: -1 | 1;
  readonly gesture: Gesture;
}

/** What the arms need to know about the rest of the body. */
export interface ArmPose {
  /** Tells people apart who are on the stage together, so they do not move in step. */
  readonly seed: number;
  /** How far they have come to life, from 0 to 1. */
  readonly awake: number;
  /** How far the hands are in their gestures, from 0 to 1. */
  readonly held: number;
  /** How the head leans and nods, for a hand that touches it. */
  readonly tilt: number;
  readonly nod: number;
}

const SHADOW = `${DARK}40`;

/** Where the sleeve on the right leaves the body. */
const SHOULDER = at(134, 118);

/** An arm as two thick strokes, so it bends like cut paper rather than like a joint. */
export function drawArm(stage: Stage, person: Look, pose: ArmPose, arm: Arm): void {
  const { canvas, moment, style } = stage;
  const { elbow, hand } = reach(moment.time, pose, arm);
  const sleeve = new Path2D(
    outlineFrom(at(arm.side * SHOULDER.x, SHOULDER.y))
      .curve({ towards: elbow, to: hand })
      .open()
  );
  const limb = (width: number, colour: string) => {
    canvas.lineWidth = width;
    canvas.strokeStyle = colour;
    canvas.lineCap = 'butt';
    canvas.stroke(sleeve);
  };

  drawHand(stage, person.skin, hand, arm, pose.seed);
  style.technique.sleeve(limb, stage.tint(person.tint), stage);
}

/** Where the elbow and the hand are now, on their way from resting to the gesture. */
function reach(time: number, pose: ArmPose, { side, gesture }: Arm) {
  const { rest } = gestures;
  const { elbow, hand, idle, onHead } = gestures[gesture];
  // The two arms of one person do not move in step.
  const wandered = idle(time, pose.seed + side * 0.31);
  const between = (resting: Point, gesturing: Point, off: Point): Point =>
    at(
      side * (resting.x + (gesturing.x - resting.x + off.x * pose.awake) * pose.held),
      resting.y + (gesturing.y - resting.y + off.y * pose.awake) * pose.held
    );
  const handNow = between(rest.hand, hand, wandered.hand);

  return {
    elbow: between(rest.elbow, elbow, wandered.elbow),
    hand: onHead ? withHead(handNow, pose) : handNow
  };
}

/** Where a hand that touches the head is, once the head has moved. */
function withHead({ x, y }: Point, { tilt, nod }: ArmPose): Point {
  const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)];

  return at(x * cos - y * sin, x * sin + y * cos + nod);
}

function drawHand(
  stage: Stage,
  skin: string,
  place: Point,
  { side, gesture }: Arm,
  seed: number
): void {
  const { canvas, moment } = stage;
  const { onHead, finger } = gestures[gesture];

  // Moved into place rather than outlined there: sketching a new outline takes far longer.
  apart(canvas, () => {
    canvas.translate(place.x, place.y);

    // In front of a face of the same colour a hand is only seen by its shadow.
    if (onHead) shade(stage, oval(0, -3, 38, 36));

    if (finger)
      apart(canvas, () => {
        canvas.rotate(side * radians(finger(moment.time, seed) - FINGER_LEAN));
        drawFinger(stage, skin);
      });

    stage.shape(oval(0, 0, 33, 31), { fill: skin, full: true });
  });
}

/** How far a finger that is not bent leans towards the face, in degrees. */
const FINGER_LEAN = 24;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Pointing straight up from the middle of the hand, and round at the tip. */
const FINGER = outlineFrom(at(-11, 0))
  .line(at(-11, -48))
  .curve({ towards: at(-11, -60), to: at(0, -60) })
  .mirrored()
  .closed();

function drawFinger(stage: Stage, skin: string): void {
  shade(stage, rectangle({ x: 0, y: -32, width: 31, height: 66 }, 15));
  stage.shape(FINGER, { fill: skin, full: true });
}

function shade({ canvas }: Stage, outline: string): void {
  canvas.fillStyle = SHADOW;
  canvas.fill(new Path2D(outline));
}
