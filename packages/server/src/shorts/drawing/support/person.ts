import { apart, clearer } from './canvas.ts';
import { settle } from './motion.ts';
import { oval, rectangle } from './outline.ts';
import type { Point } from './outline.ts';
import type { Stage } from './stage.ts';

export type Mood = 'happy' | 'proud' | 'puzzled' | 'surprised' | 'worried';

export type Gesture = 'rest' | 'point' | 'raise' | 'chin' | 'open' | 'heads';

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

export interface PersonOptions {
  /** Which member of the cast. */
  readonly who: number;
  readonly scale?: number;
  readonly mood?: Mood;
  /** What each hand does, as seen by the viewer. */
  readonly left?: Gesture;
  readonly right?: Gesture;
  /** Which way they face: -1 is left, 1 is right. */
  readonly look?: number;
  readonly talking?: boolean;
}

/** Where the elbow and the hand go for each gesture, for the arm on the right. */
const gestures: Record<Gesture, readonly [elbow: Point, hand: Point]> = {
  rest: [
    { x: 205, y: 260 },
    { x: 150, y: 430 }
  ],
  point: [
    { x: 250, y: 190 },
    { x: 330, y: -10 }
  ],
  raise: [
    { x: 260, y: 90 },
    { x: 215, y: -190 }
  ],
  chin: [
    { x: 235, y: 290 },
    { x: 52, y: 18 }
  ],
  open: [
    { x: 210, y: 270 },
    { x: 330, y: 170 }
  ],
  heads: [
    { x: 275, y: 10 },
    { x: 112, y: -150 }
  ]
};

/**
 * Someone from the waist up, with the bottom of their neck at `x`, `y`. They breathe, blink, move
 * their mouth while they talk, and swing into a gesture instead of holding it like a cut-out.
 */
export function drawPerson(stage: Stage, x: number, y: number, options: PersonOptions): void {
  const { canvas, moment } = stage;
  const { scale = 1, look = 0 } = options;
  const person = cast[options.who % cast.length]!;
  const breath = Math.sin(moment.time * 2.4 + x);

  apart(canvas, () => {
    canvas.translate(x, y + breath * 3);
    canvas.scale(scale, scale);
    stage.place({ kind: 'head', box: headOf(person.hair) });
    drawBody(stage, person);
    drawHead(stage, person, options, look * 0.05 + Math.sin(moment.time * 1.6 + x) * 0.02);
    drawArm(stage, person, -1, options.left ?? 'rest');
    drawArm(stage, person, 1, options.right ?? 'rest');
  });
}

const tallHair: Partial<Record<Hair, number>> = { bun: 324, curls: 316 };

/** The room a head takes with its hair, above the bottom of the neck. */
const headOf = (hair: Hair) => {
  const tall = tallHair[hair] ?? 270;

  return { x: 0, y: -tall / 2, width: 230, height: tall };
};

function drawBody(stage: Stage, { skin, tint }: Look): void {
  const cloth = stage.tint(tint);

  stage.shape('M-150 520L-168 150Q-160 62 -60 40L60 40Q160 62 168 150L150 520Z', {
    fill: cloth,
    full: true
  });
  stage.shape('M-40 -50L-44 44Q0 98 44 44L40 -50Z', { fill: skin, full: true });
}

function drawHead(stage: Stage, person: Look, options: PersonOptions, tilt: number): void {
  apart(stage.canvas, () => {
    stage.canvas.rotate(tilt);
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
    drawFace(stage, person, options);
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

/** An arm as two thick strokes, so it bends like cut paper rather than like a joint. */
function drawArm(stage: Stage, person: Look, side: -1 | 1, gesture: Gesture): void {
  const { canvas, moment } = stage;
  const swing = settle((moment.time - 0.25) / 0.55);
  const [restElbow, restHand] = gestures.rest;
  const [elbow, hand] = gestures[gesture];
  const wave = gesture === 'rest' ? 0 : Math.sin(moment.time * 3.2) * 7;
  const between = (from: Point, to: Point): Point => ({
    x: side * (from.x + (to.x - from.x) * swing),
    y: from.y + (to.y - from.y) * swing + wave * swing
  });
  const [bend, end] = [between(restElbow, elbow), between(restHand, hand)];
  const sleeve = new Path2D(`M${side * 134} 118Q${bend.x} ${bend.y} ${end.x} ${end.y}`);
  const cloth = stage.tint(person.tint);
  const limb = (width: number, colour: string) => {
    canvas.lineWidth = width;
    canvas.strokeStyle = colour;
    canvas.lineCap = 'butt';
    canvas.stroke(sleeve);
  };

  stage.shape(oval(end.x, end.y, 33, 31), { fill: person.skin, full: true });
  sleeves[stage.style.technique](limb, cloth, stage);
}

type Limb = (width: number, colour: string) => void;

const outlined = (limb: Limb, cloth: string, line: string) => {
  limb(66, line);
  limb(56, cloth);
};

/** Coloured in lightly over the board, as the rest of the drawing is. */
const washed = (limb: Limb, cloth: string, { canvas, ground }: Stage, strength: number) => {
  outlined(limb, ground.sky[1], ground.ink);
  apart(canvas, () => {
    canvas.globalAlpha *= strength;
    limb(56, cloth);
  });
};

const sleeves: Record<
  Stage['style']['technique'],
  (limb: Limb, cloth: string, stage: Stage) => void
> = {
  paper: (limb, cloth) => outlined(limb, cloth, '#0b133026'),
  flat: (limb, cloth, stage) => outlined(limb, cloth, `${stage.style.on[0]}40`),
  pen: (limb, cloth, { ground }) => outlined(limb, cloth, ground.ink),
  chalk: (limb, cloth, stage) => washed(limb, cloth, stage, 0.72),
  draft: (limb, cloth, stage) => washed(limb, cloth, stage, 0.86)
};

function drawFace(stage: Stage, person: Look, options: PersonOptions): void {
  const { canvas, moment, style, ground } = stage;
  const { mood = 'happy', look = 0, talking = false } = options;
  const lines = style.technique === 'chalk' || style.technique === 'draft';
  const dark = person.features ?? '#2b1a1c';
  // Those who draw in light lines switch to dark ones where the skin is light.
  const colour = lines ? clearer(person.skin, [ground.ink, dark]) : dark;
  const shift = look * 12;
  const blinking = (moment.time + options.who * 1.3) % 3.4 < 0.12;

  canvas.strokeStyle = colour;
  canvas.fillStyle = colour;
  canvas.lineCap = 'round';
  canvas.lineWidth = 6;

  for (const side of [-1, 1] as const) {
    drawEye(stage, side * 38 + shift, mood, blinking);
    drawBrow(stage, side, shift, mood);
  }

  canvas.lineWidth = 5;
  canvas.stroke(new Path2D(`M${shift * 1.5} -112q${look < 0 ? -12 : 12} 22 0 26`));
  drawMouth(stage, shift, mood, talking ? Math.abs(Math.sin(moment.time * 9)) : 0);

  if (person.glasses) drawGlasses(stage, shift, colour);
}

function drawEye({ canvas }: Stage, x: number, mood: Mood, blinking: boolean): void {
  if (blinking) canvas.stroke(new Path2D(`M${x - 11} -120h22`));
  else if (mood === 'proud') canvas.stroke(new Path2D(`M${x - 13} -116q13 -18 26 0`));
  else canvas.fill(new Path2D(oval(x, -120, 7.5, mood === 'surprised' ? 13 : 10)));
}

const brows: Record<Mood, readonly [lift: number, slant: number]> = {
  happy: [0, 0],
  proud: [4, 0],
  puzzled: [4, 9],
  surprised: [18, 0],
  worried: [6, -9]
};

function drawBrow({ canvas }: Stage, side: -1 | 1, shift: number, mood: Mood): void {
  const [lift, slant] = brows[mood];
  // Someone puzzled raises one brow and lowers the other.
  const tip = mood === 'puzzled' ? slant : side * slant;
  const x = side * 38 + shift;

  canvas.lineWidth = 8;
  canvas.stroke(
    new Path2D(`M${x - 19} ${-152 - lift - tip}Q${x} ${-162 - lift} ${x + 19} ${-152 - lift + tip}`)
  );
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
  surprised: smile,
  worried: (x) => `M${x - 20} -48q20 -18 40 0`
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
