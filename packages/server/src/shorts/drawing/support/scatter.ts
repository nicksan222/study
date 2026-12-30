import { FRAME } from './canvas.ts';

/** A number between 0 and 1 that is always the same for the same seed. */
export function scatter(seed: number): number {
  const wild = Math.sin(seed * 127.1 + 311.7) * 43758.5453;

  return wild - Math.floor(wild);
}

/** Small marks all over the frame. */
export function specks(count: number, long: number, thick: number): Path2D {
  const marks = new Path2D();

  for (let mark = 0; mark < count; mark++)
    marks.rect(
      scatter(mark * 2 + 0.5) * FRAME.width,
      scatter(mark * 3 + 0.7) * FRAME.height,
      long,
      thick
    );

  return marks;
}
