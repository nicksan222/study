import { scatter } from './scatter.ts';

/** Limits `value` to the range 0 to 1. */
export const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Starts fast and settles gently, for things that arrive. */
export const settle = (progress: number) => 1 - (1 - clamp(progress)) ** 3;

/** Starts and ends gently, for things that set off and stop again. */
export const ease = (progress: number) => clamp(progress) ** 2 * (3 - 2 * clamp(progress));

/** Arrives, passes its place slightly and comes back, for things that pop into view. */
export function pop(progress: number): number {
  const back = clamp(progress) - 1;

  return 1 + 2.7 * back ** 3 + 1.7 * back ** 2;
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
  const rounds = time / every + (seed && scatter(seed));

  return rounds - Math.floor(rounds);
}

/** Back and forth between -1 and 1, never quite the same way twice. */
export function sway(time: number, { every, seed = 0 }: Rhythm): number {
  const turned = (time / every + scatter(seed)) * TURN;

  return Math.sin(turned) * 0.75 + Math.sin(turned * 0.618 + seed) * 0.25;
}

/** Swells from 0 to 1 and back. */
export const pulse = (time: number, rhythm: Rhythm) =>
  (1 - Math.cos(loop(time, rhythm) * TURN)) / 2;

/** From 0 to 1, there for a `share` of each round, and back, for things done now and then. */
export function spell(time: number, { every, share, seed }: Rhythm & { share: number }): number {
  const at = loop(time, { every, seed }) * every;
  const length = every * share;
  const turning = Math.min(0.4, length / 3);

  return ease(at / turning) * ease((length - at) / turning);
}

/** Goes through `places` in turn, resting at each and moving on quickly to the next. */
export function visit(
  time: number,
  places: readonly number[],
  { every }: Pick<Rhythm, 'every'>
): number {
  const steps = Math.max(0, time / every);
  const step = Math.floor(steps);
  const [from, to] = [places[step % places.length]!, places[(step + 1) % places.length]!];

  return from + (to - from) * ease((steps - step - 0.8) / 0.2);
}

/** How far a blinking eye is open, from 0 to 1. The time between two blinks is never the same. */
export function eyelid(time: number, seed: number): number {
  const turn = Math.floor(time / 2.7);
  const shut = 0.3 + scatter(turn + seed * 17) * 2;

  return clamp(Math.abs(time - turn * 2.7 - shut) / 0.09 - 0.25);
}
