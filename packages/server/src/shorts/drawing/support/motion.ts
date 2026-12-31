import { scatter } from './scatter.ts';

/** Limits `value` to the range 0 to 1. */
export const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Starts fast and settles gently, for things that arrive. */
export const settle = (progress: number) => 1 - (1 - clamp(progress)) ** 3;

/** Starts and ends gently, for things that set off and stop again. */
export const ease = (progress: number) => clamp(progress) ** 2 * (3 - 2 * clamp(progress));

/** Arrives, passes its place slightly and comes back, for things that pop into view. */
export function pop(progress: number): number {
  const overshoot = 1.7;
  const toGo = clamp(progress) - 1;

  return 1 + (overshoot + 1) * toGo ** 3 + overshoot * toGo ** 2;
}

/** How far a transition of `length` seconds that starts `from` seconds in has come. */
export const during = (time: number, from: number, length: number) => clamp((time - from) / length);

/** A movement that keeps going for as long as something is on screen. */
interface Rhythm {
  /** How many seconds one round of it takes. */
  readonly every: number;
  /** Any number, such as an index or a position, so things side by side do not move in step. */
  readonly seed?: number;
}

const TURN = Math.PI * 2;

/** From 0 to 1 again and again. */
export function loop(time: number, { every, seed = 0 }: Rhythm): number {
  const headStart = seed ? scatter(seed) : 0;
  const rounds = time / every + headStart;

  return rounds - Math.floor(rounds);
}

/** Back and forth between -1 and 1, never quite the same way twice. */
export function sway(time: number, { every, seed = 0 }: Rhythm): number {
  const angle = (time / every + scatter(seed)) * TURN;
  const main = Math.sin(angle);
  // At this pace the smaller wave never falls into step with the main one.
  const offbeat = Math.sin(angle * 0.618 + seed);

  return main * 0.75 + offbeat * 0.25;
}

/** A quick movement to and fro between -1 and 1, `times` a second. */
export const shake = (time: number, times: number) => Math.sin(time * times * Math.PI * 2);

/** Swells from 0 to 1 and back. */
export const pulse = (time: number, rhythm: Rhythm) =>
  (1 - Math.cos(loop(time, rhythm) * TURN)) / 2;

/** From 0 to 1, there for a `share` of each round, and back, for things done now and then. */
export function spell(time: number, { every, share, seed }: Rhythm & { share: number }): number {
  const passed = loop(time, { every, seed }) * every;
  const length = every * share;
  const fade = Math.min(0.4, length / 3);

  return ease(passed / fade) * ease((length - passed) / fade);
}

/** The share of its time at a place that `visit` spends on the way to the next. */
const MOVING_ON = 0.2;

/** Goes through `places` in turn, resting at each and moving on quickly to the next. */
export function visit(
  time: number,
  places: readonly number[],
  { every }: Pick<Rhythm, 'every'>
): number {
  const visits = Math.max(0, time / every);
  const visited = Math.floor(visits);
  const here = places[visited % places.length]!;
  const next = places[(visited + 1) % places.length]!;
  const stayed = visits - visited;

  return here + (next - here) * ease((stayed - (1 - MOVING_ON)) / MOVING_ON);
}

/** Each stretch of this many seconds has one blink in it. */
const BLINK_EVERY = 2.7;

/** How many seconds the eye takes to shut, and to open again. */
const EYELID_MOVES = 0.09;

/** How far a blinking eye is open, from 0 to 1. The time between two blinks is never the same. */
export function eyelid(time: number, seed: number): number {
  const stretch = Math.floor(time / BLINK_EVERY);
  const blink = 0.3 + scatter(stretch + seed * 17) * 2;
  const fromBlink = Math.abs(time - stretch * BLINK_EVERY - blink);

  // Taking off a little keeps the eye shut for a moment.
  return clamp(fromBlink / EYELID_MOVES - 0.25);
}
