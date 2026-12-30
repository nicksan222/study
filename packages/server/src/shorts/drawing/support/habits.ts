import { loop, pulse, spell, sway } from './motion.ts';

/** How something is moved from its place. Lengths are shares of its size. */
export interface Move {
  readonly across?: number;
  readonly up?: number;
  /** In degrees. */
  readonly turn?: number;
  /** How much larger it is, as a share. */
  readonly grow?: number;
  /** The height it turns and grows around: 0 is its middle, 0.5 its foot and -0.5 its top. */
  readonly pivot?: number;
}

/** What something does while nothing happens to it. `time` counts from its arrival. */
export type Habit = (time: number, seed: number) => Move;

const known = {
  /** Bobs up and down and tilts a little. */
  float: (time, seed) => ({
    up: 0.022 * sway(time, { every: 3.4, seed }),
    turn: 2.5 * sway(time, { every: 4.6, seed: seed + 1 })
  }),

  /** Two quick beats and a rest. */
  beat: (time) => {
    const beaten = (since: number) => spell(since, { every: 1.2, share: 0.28 });

    return { grow: 0.07 * beaten(time) + 0.05 * beaten(time - 0.36) };
  },

  /** Turns steadily, by so many degrees a second. */
  spin: (time) => ({ turn: time * 26 }),

  /** Rooted at the foot, with the wind in the top. */
  bend: (time, seed) => ({ turn: 3.2 * sway(time, { every: 3.2, seed }), pivot: 0.45 }),

  /** Hung from the top. */
  swing: (time, seed) => ({ turn: 5 * sway(time, { every: 2.2, seed }), pivot: -0.42 }),

  rock: (time, seed) => ({
    turn: 4 * sway(time, { every: 2.8, seed }),
    up: 0.018 * sway(time, { every: 2.1, seed: seed + 1 }),
    pivot: 0.3
  }),

  /** Barely enough to be seen, so what is written on it can still be read. */
  lean: (time, seed) => ({ turn: 3 * sway(time, { every: 3.2, seed }) }),

  drift: (time, seed) => ({
    across: 0.035 * sway(time, { every: 5, seed }),
    up: 0.015 * sway(time, { every: 3.6, seed: seed + 1 })
  }),

  /** Off the ground and shaking a little. */
  hover: (time, seed) => ({
    up: 0.035 * pulse(time, { every: 2.4, seed }),
    across: 0.006 * sway(time, { every: 0.35, seed })
  }),

  flicker: (time, seed) => ({
    grow: 0.035 * sway(time, { every: 0.9, seed }),
    turn: 1.5 * sway(time, { every: 1.3, seed: seed + 1 }),
    pivot: 0.45
  }),

  glow: (time, seed) => ({ grow: 0.05 * pulse(time, { every: 2.2, seed }) }),

  /** Rings: shakes quickly for a moment, then keeps still. */
  shake: (time) => {
    const ringing = spell(time, { every: 2.6, share: 0.35 });
    const shaken = Math.sin(loop(time, { every: 0.3 }) * Math.PI * 2);

    return { turn: 7 * ringing * shaken };
  }
} satisfies Record<string, Habit>;

export type HabitName = keyof typeof known;

export const habits: Readonly<Record<HabitName, Habit>> = known;
