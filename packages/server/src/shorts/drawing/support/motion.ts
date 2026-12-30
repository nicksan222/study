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

// Idle movement. A `seed`, such as an index or a position, keeps things that move side by side
// from moving in step.

const TURN = Math.PI * 2;

/** From 0 to 1 again and again, every `seconds`. */
export function loop(time: number, seconds: number, seed = 0): number {
  const rounds = time / seconds + (seed && scatter(seed));

  return rounds - Math.floor(rounds);
}

/** Back and forth between -1 and 1, about every `seconds`, never quite the same way twice. */
export function sway(time: number, seconds: number, seed = 0): number {
  const turned = (time / seconds + scatter(seed)) * TURN;

  return Math.sin(turned) * 0.75 + Math.sin(turned * 0.618 + seed) * 0.25;
}

/** Swells from 0 to 1 and back every `seconds`. */
export const pulse = (time: number, seconds: number, seed = 0) =>
  (1 - Math.cos(loop(time, seconds, seed) * TURN)) / 2;

/** From 0 to 1, there for `share` of every `seconds` and back, for things done now and then. */
export function spell(time: number, seconds: number, share: number, seed = 0): number {
  const at = loop(time, seconds, seed) * seconds;
  const length = seconds * share;
  const turning = Math.min(0.4, length / 3);

  return ease(at / turning) * ease((length - at) / turning);
}

/** Goes through `places` one after the other, resting at each and moving on quickly. */
export function visit(time: number, places: readonly number[], seconds: number): number {
  const steps = Math.max(0, time / seconds);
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
