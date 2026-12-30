import { clamp } from './motion.ts';
import { at } from './outline.ts';
import type { Point } from './outline.ts';

/**
 * The first `progress` of a line through the points, for one that is still being drawn. It ends
 * where the pencil is now, and has no points before it starts.
 */
export function firstPart(points: readonly Point[], progress: number): Point[] {
  const stretches = points.slice(1).map((to, index) => {
    const from = points[index]!;

    return { from, to, length: Math.hypot(to.x - from.x, to.y - from.y) };
  });
  const whole = stretches.reduce((sum, { length }) => sum + length, 0);
  let left = whole * clamp(progress);

  if (left <= 0) return [];

  const drawn = [points[0]!];

  for (const { from, to, length } of stretches) {
    if (left <= 0) break;

    const share = Math.min(1, left / (length || 1));

    drawn.push(at(from.x + (to.x - from.x) * share, from.y + (to.y - from.y) * share));
    left -= length;
  }

  return drawn;
}
