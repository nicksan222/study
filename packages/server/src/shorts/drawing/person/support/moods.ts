import { pulse, shake, spell, sway, visit } from '../../support/motion.ts';
import { at, bow, outlineFrom } from '../../support/outline.ts';
import type { Point } from '../../support/outline.ts';

export type Mood = 'happy' | 'proud' | 'puzzled' | 'surprised';

/** What a mood does to someone at one moment. Turns are in radians and lengths in pixels. */
export interface Bearing {
  /** How far the head leans to the right. */
  readonly tilt: number;
  /** How far the head is nodded down. */
  readonly nod: number;
  /** Where the eyes look beside where the face is turned. */
  readonly glance: Point;
  /** How far each brow is raised, seen from the front. */
  readonly brows: { readonly left: number; readonly right: number };
  /** How far the chest is out, from 0 to 1. */
  readonly chest: number;
  /** How far the whole body is off its place. */
  readonly bounce: number;
  /** How wide the eyes are, against the usual 1. */
  readonly wide: number;
}

/** Everything one mood looks like: what the face shows, and how the rest moves with it. */
interface Expression {
  /** Round and this tall, or narrowed by a smile. */
  readonly eyes: { readonly tall: number } | 'smiling';
  /** How high the brows sit, and how far the right end of each is below its left end. */
  readonly brows: { readonly lift: number; readonly slant: number };
  /** The closed mouth, around the middle of the face at `x`. */
  readonly mouth: ((x: number) => string) | 'agape';
  move(time: number, seed: number, talking: number): Partial<Bearing>;
}

const even = (height: number) => ({ left: height, right: height });

export const expressions: Record<Mood, Expression> = {
  /** Bounces with the words while talking, and nods along while listening. */
  happy: {
    eyes: { tall: 10 },
    brows: { lift: 0, slant: 0 },
    mouth: (x) => bow(at(x, -62), 48, 26),
    move(time, seed, talking) {
      const speaking = 3 * pulse(time, { every: 1.1, seed });
      const agreeing =
        9 * spell(time, { every: 2.8, share: 0.4, seed }) * pulse(time, { every: 0.55 });

      return {
        tilt: 0.035 * sway(time, { every: 3.3, seed }),
        nod: talking * speaking + (1 - talking) * agreeing,
        glance: at(visit(time, [0, 0, 5, 0, -4], { every: 1.3 }), 0),
        brows: even(5 * spell(time, { every: 3.1, share: 0.3, seed })),
        bounce: talking * 7 * pulse(time, { every: 0.75, seed })
      };
    }
  },
  /** Chin up and chest out with every breath. */
  proud: {
    eyes: 'smiling',
    brows: { lift: 4, slant: 0 },
    mouth: (x) => bow(at(x, -64), 56, 34),
    move(time, seed) {
      const chest = pulse(time, { every: 2.8, seed });

      return { tilt: 0.03 * sway(time, { every: 4.2, seed }), nod: -6 * chest, chest };
    }
  },
  /** Looks for the answer in one corner after the other, and leans the head to match. */
  puzzled: {
    eyes: { tall: 10 },
    // One brow is up and the other down, so both slant the same way.
    brows: { lift: 4, slant: 9 },
    mouth: (x) =>
      outlineFrom(at(x - 18, -52))
        .curve({ towards: at(x, -62), to: at(x + 18, -56) })
        .open(),
    move(time) {
      const search = (part: (corner: Corner) => number) =>
        visit(time, corners.map(part), { every: 1.4 });

      return {
        tilt: search(({ tilt }) => tilt),
        nod: search(({ nod }) => nod),
        glance: at(
          search(({ glance }) => glance.x),
          search(({ glance }) => glance.y)
        ),
        brows: {
          left: search(({ brows }) => brows.left),
          right: search(({ brows }) => brows.right)
        }
      };
    }
  },
  /** Shakes the head in disbelief, eyes wide. */
  surprised: {
    eyes: { tall: 13 },
    brows: { lift: 18, slant: 0 },
    mouth: 'agape',
    move(time, seed) {
      const amazement = pulse(time, { every: 1.9, seed });

      return {
        tilt: 0.06 * spell(time, { every: 2.8, share: 0.6, seed }) * shake(time, 1.1),
        glance: at(4 * sway(time, { every: 2.3, seed }), 0),
        brows: even(7 * amazement),
        wide: 1 + 0.18 * amazement
      };
    }
  }
};

/** How someone puzzled holds their head while they look into one corner for the answer. */
type Corner = Pick<Bearing, 'tilt' | 'nod' | 'glance' | 'brows'>;

/** Up to the left, up to the right, further right, then down. */
const corners: readonly Corner[] = [
  { tilt: -0.1, nod: 0, glance: at(-9, -8), brows: { left: 0, right: 10 } },
  { tilt: -0.09, nod: 3, glance: at(6, -8), brows: { left: 2, right: 0 } },
  { tilt: 0.1, nod: 0, glance: at(9, -6), brows: { left: 13, right: -2 } },
  { tilt: 0.03, nod: 5, glance: at(-2, 5), brows: { left: 4, right: 4 } }
];

/** How someone holds themselves, with the movement of their mood as strong as `awake` is. */
export function bearing(
  mood: Mood,
  time: number,
  { seed, talking, awake }: { seed: number; talking: number; awake: number }
): Bearing {
  const {
    tilt = 0,
    nod = 0,
    glance = at(0, 0),
    brows = even(0),
    chest = 0,
    bounce = 0,
    wide = 1
  } = expressions[mood].move(time, seed, talking);

  return {
    tilt: tilt * awake,
    nod: nod * awake,
    glance: at(glance.x * awake, glance.y * awake),
    brows: { left: brows.left * awake, right: brows.right * awake },
    chest: chest * awake,
    bounce: bounce * awake,
    wide: 1 + (wide - 1) * awake
  };
}
