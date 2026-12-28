/** Limits `value` to the range 0 to 1. */
export const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Starts fast and settles gently, for things that arrive. */
export const settle = (progress: number) => 1 - (1 - clamp(progress)) ** 3;

/** Arrives, passes its place slightly and comes back, for things that pop into view. */
export function pop(progress: number): number {
  const back = clamp(progress) - 1;

  return 1 + 2.7 * back ** 3 + 1.7 * back ** 2;
}

/** How far a transition of `length` seconds that starts `from` seconds in has come. */
export const during = (time: number, from: number, length: number) => clamp((time - from) / length);
