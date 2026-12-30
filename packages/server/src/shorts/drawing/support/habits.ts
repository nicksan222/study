import { loop, pulse, spell, sway } from './motion.ts';

/** How something is moved from its place. Lengths are shares of its size. */
export interface Move {
  readonly across?: number;
  readonly up?: number;
  /** In degrees. */
  readonly turn?: number;
  /** How much larger it is, as a share. */
  readonly grow?: number;
  /** Where it turns and grows from, from its middle, down to 0.5 at its foot. */
  readonly pivot?: number;
}

/** What something does while nothing happens to it. `time` counts from its arrival. */
export type Habit = (time: number, seed: number) => Move;

const known = {
  float: (time, seed) => ({
    up: 0.022 * sway(time, 3.4, seed),
    turn: 2.5 * sway(time, 4.6, seed + 1)
  }),

  /** Two quick beats and a rest. */
  beat: (time) => ({
    grow: 0.07 * spell(time, 1.2, 0.28) + 0.05 * spell(time - 0.36, 1.2, 0.28)
  }),

  spin: (time) => ({ turn: time * 26 }),

  /** Rooted at the foot, with the wind in the top. */
  bend: (time, seed) => ({ turn: 3.2 * sway(time, 3.2, seed), pivot: 0.45 }),

  /** Hung from the top. */
  swing: (time, seed) => ({ turn: 5 * sway(time, 2.2, seed), pivot: -0.42 }),

  rock: (time, seed) => ({
    turn: 4 * sway(time, 2.8, seed),
    up: 0.018 * sway(time, 2.1, seed + 1),
    pivot: 0.3
  }),

  /** Barely enough to be seen, so what is written on it can still be read. */
  lean: (time, seed) => ({ turn: 3 * sway(time, 3.2, seed) }),

  drift: (time, seed) => ({
    across: 0.035 * sway(time, 5, seed),
    up: 0.015 * sway(time, 3.6, seed + 1)
  }),

  /** Off the ground and shaking a little. */
  hover: (time, seed) => ({
    up: 0.035 * pulse(time, 2.4, seed),
    across: 0.006 * sway(time, 0.35, seed)
  }),

  flicker: (time, seed) => ({
    grow: 0.035 * sway(time, 0.9, seed),
    turn: 1.5 * sway(time, 1.3, seed + 1),
    pivot: 0.45
  }),

  glow: (time, seed) => ({ grow: 0.05 * pulse(time, 2.2, seed) }),

  /** Turned over at once, then left alone. */
  tick: (time) => ({
    turn: 7 * spell(time, 2.6, 0.35) * Math.sin(loop(time, 0.3) * Math.PI * 2)
  })
} satisfies Record<string, Habit>;

export type HabitName = keyof typeof known;

export const habits: Readonly<Record<HabitName, Habit>> = known;
