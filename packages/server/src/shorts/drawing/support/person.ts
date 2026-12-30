import { apart, clearer } from './canvas.ts';
import { ease, eyelid, during, settle, sway } from './motion.ts';
import { oval, rectangle } from './outline.ts';
import type { Point } from './outline.ts';
import { bearing, gestures } from './person-habits.ts';
import type { Bearing, Gesture, Mood } from './person-habits.ts';
import type { Stage } from './stage.ts';

type Hair = 'short' | 'bob' | 'bun' | 'curls' | 'bald' | 'scarf';

interface Look {
  readonly skin: string;
  /** The colour of the eyes and mouth, when the usual one is hard to see on this skin. */
  readonly features?: string;
  readonly hair: Hair;
  readonly colour: string;
  readonly glasses?: boolean;
  readonly tint: number;
}

/** The people who appear. Scenes with two take two who differ, and later scenes bring others. */
const cast: readonly [Look, ...Look[]] = [
  { skin: '#8d5a3b', hair: 'curls', colour: '#241a1e', tint: 1 },
  { skin: '#f0c19c', hair: 'bun', colour: '#a3482a', glasses: true, tint: 2 },
  { skin: '#c98d62', hair: 'short', colour: '#2b2430', tint: 0 },
  { skin: '#f3cfb1', hair: 'bob', colour: '#e0b04c', tint: 3 },
  { skin: '#6b4230', features: '#1b0f0b', hair: 'bald', colour: '#241a1e', glasses: true, tint: 0 },
  { skin: '#deac82', hair: 'scarf', colour: '#c2477a', tint: 2 }
];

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
interface Pose extends Bearing {
  /** Tells people apart who are on the stage together, so they do not move in step. */
  readonly seed: number;
  /** How far they have come to life, from 0 to 1. */
  readonly awake: number;
  /** How far the hands are in their gestures, from 0 to 1. */
  readonly held: number;
}

function poseOf({ moment: { time } }: Stage, options: PersonOptions): Pose {
  const { who, mood = 'happy', look = 0, talking = 0 } = options;
  const seed = who + 1;
  const awake = ease(during(time, 0.5, 0.9));
  const { held = settle((time - 0.25) / 0.55) } = options;
  const moved = bearing(mood, time, { seed, talking, awake });

  return { ...moved, tilt: moved.tilt + look * 0.05, seed, awake, held };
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
  const { scale = 1 } = options;
  const person = cast[options.who % cast.length]!;
  const pose = poseOf(stage, options);
  const breath = Math.sin(moment.time * 2.4 + x);

  apart(canvas, () => {
    canvas.translate(x, y + breath * 3);
    canvas.scale(scale, scale);
    canvas.translate(0, WAIST - pose.bounce);
    canvas.rotate(0.013 * sway(moment.time, 5.2, pose.seed) * pose.awake);
    canvas.translate(0, -WAIST);
    stage.place({ kind: 'head', box: headOf(person.hair) });
    drawBody(stage, person, pose);
    drawHead(stage, person, options, pose);
    drawArm(stage, person, pose, { side: -1, gesture: options.left ?? 'rest' });
    drawArm(stage, person, pose, { side: 1, gesture: options.right ?? 'rest' });
  });
}

const tallHair: Partial<Record<Hair, number>> = { bun: 324, curls: 316 };

/** The room a head takes with its hair, above the bottom of the neck. */
const headOf = (hair: Hair) => {
  const tall = tallHair[hair] ?? 270;

  return { x: 0, y: -tall / 2, width: 230, height: tall };
};

function drawBody(stage: Stage, { skin, tint }: Look, { chest }: Pose): void {
  apart(stage.canvas, () => {
    // Out and up from the waist, by less than the sleeves cover at the shoulders.
    stage.zoom({ x: 0, y: WAIST }, 1 + 0.03 * chest);
    stage.shape('M-150 520L-168 150Q-160 62 -60 40L60 40Q160 62 168 150L150 520Z', {
      fill: stage.tint(tint),
      full: true
    });
  });
  stage.shape('M-40 -50L-44 44Q0 98 44 44L40 -50Z', { fill: skin, full: true });
}

function drawHead(stage: Stage, person: Look, options: PersonOptions, pose: Pose): void {
  apart(stage.canvas, () => {
    stage.canvas.translate(0, pose.nod);
    stage.canvas.rotate(pose.tilt);
    hairBehind[person.hair]?.(stage, person.colour);
    stage.shape(oval(-92, -118, 17, 24), { fill: person.skin, full: true });
    stage.shape(oval(92, -118, 17, 24), { fill: person.skin, full: true });
    stage.shape(
      'M-92 -150Q-96 -40 -44 -16Q0 4 44 -16Q96 -40 92 -150Q88 -232 0 -232Q-88 -232 -92 -150Z',
      {
        fill: person.skin,
        full: true
      }
    );
    drawFace(stage, person, options, pose);
    hairInFront[person.hair]?.(stage, person.colour);
  });
}

const hairBehind: Partial<Record<Hair, (stage: Stage, colour: string) => void>> = {
  bob: (stage, fill) =>
    stage.shape('M-122 -10Q-140 -262 0 -262Q140 -262 122 -10Q60 10 0 -10Q-60 10 -122 -10Z', {
      fill,
      full: true
    }),
  bun: (stage, fill) => stage.shape(oval(6, -276, 52, 48), { fill, full: true }),
  curls(stage, fill) {
    for (const [x, y, r] of [
      [-92, -170, 50],
      [92, -170, 50],
      [-56, -238, 56],
      [56, -238, 56],
      [0, -258, 58]
    ] as const)
      stage.shape(oval(x, y, r), { fill, full: true });
  },
  scarf: (stage, fill) =>
    stage.shape(
      'M-150 96Q-126 40 -118 -120Q-116 -262 0 -262Q116 -262 118 -120Q126 40 150 96Q0 150 -150 96Z',
      { fill, full: true }
    )
};

const hairInFront: Partial<Record<Hair, (stage: Stage, colour: string) => void>> = {
  short: (stage, fill) =>
    stage.shape(
      'M-104 -128Q-122 -262 6 -264Q122 -262 104 -126Q92 -176 52 -196Q-10 -170 -74 -192Q-94 -170 -104 -128Z',
      { fill, full: true }
    ),
  bob: (stage, fill) =>
    stage.shape(
      'M-106 -96Q-122 -250 0 -250Q122 -250 106 -96Q96 -176 34 -204Q-20 -160 -90 -160Q-102 -130 -106 -96Z',
      { fill, full: true }
    ),
  bun: (stage, fill) =>
    stage.shape(
      'M-104 -120Q-112 -248 0 -248Q112 -248 104 -120Q84 -190 0 -198Q-84 -190 -104 -120Z',
      { fill, full: true }
    ),
  curls(stage, fill) {
    for (const [x, y, r] of [
      [-62, -212, 34],
      [-14, -226, 38],
      [38, -220, 36],
      [78, -192, 28],
      [-90, -180, 26]
    ] as const)
      stage.shape(oval(x, y, r), { fill, full: true });
  },
  scarf: (stage, fill) =>
    stage.shape('M-112 -30Q-132 -254 0 -254Q132 -254 112 -30Q98 -196 0 -200Q-98 -196 -112 -30Z', {
      fill,
      full: true
    })
};

/** Where a hand that touches the head is, once the head has moved. */
function withHead({ x, y }: Point, { tilt, nod }: Pose): Point {
  const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)];

  return { x: x * cos - y * sin, y: x * sin + y * cos + nod };
}

interface Arm {
  readonly side: -1 | 1;
  readonly gesture: Gesture;
}

/** Where the elbow and the hand are now. */
function reach({ moment: { time } }: Stage, pose: Pose, { side, gesture }: Arm): [Point, Point] {
  const { rest } = gestures;
  const { elbow, hand, idle, onHead } = gestures[gesture];
  const moved = idle(time, pose.seed + side * 0.31);
  const between = (from: Point, to: Point, [x, y]: readonly [number, number]): Point => ({
    x: side * (from.x + (to.x - from.x + x * pose.awake) * pose.held),
    y: from.y + (to.y - from.y + y * pose.awake) * pose.held
  });
  const end = between(rest.hand, hand, moved.hand);

  return [between(rest.elbow, elbow, moved.elbow), onHead ? withHead(end, pose) : end];
}

const FINGER = 'M-11 0V-48Q-11 -60 0 -60Q11 -60 11 -48V0Z';

/** A hand at `at`, with one finger up and bent by `finger` degrees if that is given. */
function drawHand(
  stage: Stage,
  { skin }: Look,
  at: Point,
  { side, gesture }: Arm,
  finger?: number
) {
  const { canvas } = stage;

  // Moved into place rather than outlined there: sketching a new outline takes far longer.
  apart(canvas, () => {
    canvas.translate(at.x, at.y);

    // In front of a face of the same colour a hand is only seen by its shadow.
    if (gestures[gesture].onHead) {
      canvas.fillStyle = '#2b1a1c40';
      canvas.fill(new Path2D(oval(0, -3, 38, 36)));
    }

    if (finger !== undefined)
      apart(canvas, () => {
        canvas.rotate((side * (finger - 24) * Math.PI) / 180);
        canvas.fillStyle = '#2b1a1c40';
        canvas.fill(new Path2D(rectangle({ x: 0, y: -32, width: 31, height: 66 }, 15)));
        stage.shape(FINGER, { fill: skin, full: true });
      });

    stage.shape(oval(0, 0, 33, 31), { fill: skin, full: true });
  });
}

/** An arm as two thick strokes, so it bends like cut paper rather than like a joint. */
function drawArm(stage: Stage, person: Look, pose: Pose, arm: Arm): void {
  const { canvas } = stage;
  const [bend, end] = reach(stage, pose, arm);
  const sleeve = new Path2D(`M${arm.side * 134} 118Q${bend.x} ${bend.y} ${end.x} ${end.y}`);
  const limb = (width: number, colour: string) => {
    canvas.lineWidth = width;
    canvas.strokeStyle = colour;
    canvas.lineCap = 'butt';
    canvas.stroke(sleeve);
  };

  drawHand(stage, person, end, arm, gestures[arm.gesture].finger?.(stage.moment.time, pose.seed));
  stage.style.technique.sleeve(limb, stage.tint(person.tint), stage);
}

function drawFace(stage: Stage, person: Look, options: PersonOptions, pose: Pose): void {
  const { canvas, moment, style, ground } = stage;
  const { mood = 'happy', look = 0, talking = 0 } = options;
  const dark = person.features ?? '#2b1a1c';
  // Those who draw in light lines switch to dark ones where the skin is light.
  const colour = style.technique.lightLines ? clearer(person.skin, [ground.ink, dark]) : dark;
  // The face turns a little way after the eyes.
  const shift = look * 12 + pose.glance[0] * 0.5;
  const open = eyelid(moment.time, pose.seed);

  canvas.strokeStyle = colour;
  canvas.fillStyle = colour;
  canvas.lineCap = 'round';

  for (const [index, side] of ([-1, 1] as const).entries()) {
    const eye = { x: side * 38 + shift + pose.glance[0] * 0.5, y: -120 + pose.glance[1] };

    canvas.lineWidth = 6;
    drawEye(stage, eye, mood, open * pose.wide);
    drawBrow(stage, side * 38 + shift, mood, pose.brows[index]!);
  }

  canvas.lineWidth = 5;
  canvas.stroke(new Path2D(`M${shift * 1.5} -112q${look < 0 ? -12 : 12} 22 0 26`));
  drawMouth(stage, shift, mood, talking * Math.abs(Math.sin(moment.time * 9)));

  if (person.glasses) drawGlasses(stage, shift, colour);
}

/** `open` is 0 for a shut eye and 1 for one as wide as the mood has it. */
function drawEye({ canvas }: Stage, { x, y }: Point, mood: Mood, open: number): void {
  if (open < 0.3) canvas.stroke(new Path2D(`M${x - 11} ${y}h22`));
  else if (mood === 'proud') canvas.stroke(new Path2D(`M${x - 13} -116q13 -18 26 0`));
  else canvas.fill(new Path2D(oval(x, y, 7.5, (mood === 'surprised' ? 13 : 10) * open)));
}

/** Someone puzzled raises one brow and lowers the other, so both slant the same way. */
const brows: Record<Mood, readonly [lift: number, slant: number]> = {
  happy: [0, 0],
  proud: [4, 0],
  puzzled: [4, 9],
  surprised: [18, 0]
};

function drawBrow({ canvas }: Stage, x: number, mood: Mood, raised: number): void {
  const [lift, slant] = brows[mood];
  const y = -152 - lift - raised;

  canvas.lineWidth = 8;
  canvas.stroke(new Path2D(`M${x - 19} ${y - slant}Q${x} ${y - 10} ${x + 19} ${y + slant}`));
}

function drawMouth({ canvas }: Stage, x: number, mood: Mood, open: number): void {
  canvas.lineWidth = 6;

  if (open > 0.2 || mood === 'surprised')
    canvas.fill(new Path2D(oval(x, -54, 17, 7 + Math.max(open, 0.5) * 13)));
  else canvas.stroke(new Path2D(restingMouths[mood](x)));
}

const smile = (x: number) => `M${x - 24} -62q24 26 48 0`;

const restingMouths: Record<Mood, (x: number) => string> = {
  happy: smile,
  proud: (x) => `M${x - 28} -64q28 34 56 0`,
  puzzled: (x) => `M${x - 18} -52q18 -10 36 -4`,
  surprised: smile
};

function drawGlasses({ canvas }: Stage, shift: number, colour: string): void {
  canvas.strokeStyle = colour;
  canvas.lineWidth = 5;

  for (const side of [-1, 1])
    canvas.stroke(
      new Path2D(rectangle({ x: side * 40 + shift, y: -119, width: 62, height: 50 }, 20))
    );

  canvas.stroke(new Path2D(`M${shift - 9} -123h18`));
}
