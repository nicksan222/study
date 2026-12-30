import { pulse, spell, sway, visit } from './motion.ts';
import type { Point } from './outline.ts';

export type Mood = 'happy' | 'proud' | 'puzzled' | 'surprised';

export type Gesture = 'rest' | 'raise' | 'chin' | 'open' | 'heads';

/** How far something is from where it rests. */
type Shift = readonly [x: number, y: number];

interface GestureHabit {
  /** Where the elbow and the hand go, for the arm on the right. */
  readonly elbow: Point;
  readonly hand: Point;
  /** Whether the hand touches the head and has to go where the head goes. */
  readonly onHead?: boolean;
  /** How far a raised finger is bent to the side, in degrees. Without it the hand is a fist. */
  finger?(time: number, seed: number): number;
  /** What the arm does while it holds the gesture. */
  idle(time: number, seed: number): { readonly elbow: Shift; readonly hand: Shift };
}

/** A quick movement to and fro, `times` a second. */
const shake = (time: number, times: number) => Math.sin(time * times * Math.PI * 2);

const scratching = (time: number, seed: number) => spell(time, 2.6, 0.45, seed) * shake(time, 3);

export const gestures: Record<Gesture, GestureHabit> = {
  rest: {
    elbow: { x: 205, y: 260 },
    hand: { x: 150, y: 430 },
    idle: (time, seed) => ({ elbow: [5 * sway(time, 3.8, seed), 0], hand: [0, 0] })
  },
  /** Waves from the elbow in short bursts, and wanders a little between them. */
  raise: {
    elbow: { x: 260, y: 90 },
    hand: { x: 215, y: -190 },
    idle(time, seed) {
      const wave = spell(time, 3.6, 0.45, seed) * shake(time, 1.5);

      return {
        elbow: [4 * sway(time, 2.9, seed), 5 * sway(time, 2.3, seed + 1)],
        hand: [6 * sway(time, 2.9, seed) + 24 * wave, 9 * sway(time, 2.3, seed + 1)]
      };
    }
  },
  /** Scratches the chin for a moment, rests, and strokes along it before the next time. */
  chin: {
    elbow: { x: 235, y: 290 },
    hand: { x: 56, y: 22 },
    onHead: true,
    finger: (time, seed) => 6 * sway(time, 1.9, seed) + 13 * scratching(time, seed),
    idle(time, seed) {
      const stroke = 11 * sway(time, 3.1, seed);
      const scratch = 6 * scratching(time, seed);

      return { elbow: [scratch, 12 * sway(time, 3.1, seed)], hand: [stroke, scratch] };
    }
  },
  /** Weighs what is said, up on every point made. */
  open: {
    elbow: { x: 210, y: 270 },
    hand: { x: 330, y: 170 },
    idle(time, seed) {
      const point = pulse(time, 1.5, seed) * (0.5 + 0.5 * pulse(time, 4.1, seed + 1));

      return { elbow: [0, -8 * point], hand: [12 * sway(time, 2.7, seed), 10 - 34 * point] };
    }
  },
  /** Holds on to the head, with the elbows going in and out. */
  heads: {
    elbow: { x: 275, y: 10 },
    hand: { x: 112, y: -150 },
    onHead: true,
    idle: (time, seed) => ({
      elbow: [10 * sway(time, 1.9, seed), 12 * sway(time, 2.4, seed + 1)],
      hand: [3 * sway(time, 1.3, seed), 0]
    })
  }
};

/** What a mood does to someone at one moment. Turns are in radians and lengths in pixels. */
export interface Bearing {
  /** How the head leans, and how far it nods down. */
  readonly tilt: number;
  readonly nod: number;
  /** Where the eyes look beside where the face is turned. */
  readonly glance: Shift;
  /** How far each brow is raised, seen from the front. */
  readonly brows: readonly [left: number, right: number];
  /** How far the chest is out, from 0 to 1. */
  readonly chest: number;
  /** How far the whole body is off its place. */
  readonly bounce: number;
  /** How wide the eyes are, against the usual 1. */
  readonly wide: number;
}

const calm: Bearing = {
  tilt: 0,
  nod: 0,
  glance: [0, 0],
  brows: [0, 0],
  chest: 0,
  bounce: 0,
  wide: 1
};

const bearings: Record<Mood, (time: number, seed: number, talking: number) => Partial<Bearing>> = {
  /** Bounces with the words while talking, and nods along while listening. */
  happy: (time, seed, talking) => ({
    tilt: 0.035 * sway(time, 3.3, seed),
    nod:
      talking * 3 * pulse(time, 1.1, seed) +
      (1 - talking) * 9 * spell(time, 2.8, 0.4, seed) * pulse(time, 0.55),
    glance: [visit(time, [0, 0, 5, 0, -4], 1.3), 0],
    brows: [5 * spell(time, 3.1, 0.3, seed), 5 * spell(time, 3.1, 0.3, seed)],
    bounce: talking * 7 * pulse(time, 0.75, seed)
  }),
  proud: (time, seed) => ({
    tilt: 0.03 * sway(time, 4.2, seed),
    nod: -6 * pulse(time, 2.8, seed),
    chest: pulse(time, 2.8, seed)
  }),
  /** Looks for the answer up in one corner, then in the other, and leans the head to match. */
  puzzled: (time) => ({
    tilt: visit(time, [-0.1, -0.09, 0.1, 0.03], 1.4),
    nod: visit(time, [0, 3, 0, 5], 1.4),
    glance: [visit(time, [-9, 6, 9, -2], 1.4), visit(time, [-8, -8, -6, 5], 1.4)],
    brows: [visit(time, [0, 2, 13, 4], 1.4), visit(time, [10, 0, -2, 4], 1.4)]
  }),
  /** Shakes the head in disbelief, eyes wide. */
  surprised: (time, seed) => ({
    tilt: 0.06 * spell(time, 2.8, 0.6, seed) * shake(time, 1.1),
    glance: [4 * sway(time, 2.3, seed), 0],
    brows: [7 * pulse(time, 1.9, seed), 7 * pulse(time, 1.9, seed)],
    wide: 1 + 0.18 * pulse(time, 1.9, seed)
  })
};

/** How someone holds themselves, with the movement of their mood as strong as `awake` is. */
export function bearing(
  mood: Mood,
  time: number,
  { seed, talking, awake }: { seed: number; talking: number; awake: number }
): Bearing {
  const { tilt, nod, glance, brows, chest, bounce, wide } = {
    ...calm,
    ...bearings[mood](time, seed, talking)
  };

  return {
    tilt: tilt * awake,
    nod: nod * awake,
    glance: [glance[0] * awake, glance[1] * awake],
    brows: [brows[0] * awake, brows[1] * awake],
    chest: chest * awake,
    bounce: bounce * awake,
    wide: 1 + (wide - 1) * awake
  };
}
