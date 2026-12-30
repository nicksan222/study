import type { Box } from '../../drawing/support/layout.ts';
import { compact } from '../../drawing/support/numbers.ts';
import { oval } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { sameSize } from './same-size.ts';

/** The room kept above and below a line for the amounts written next to it. */
const MARGIN = 112;

/** The room of one amount, wide enough for "123,5 Mln". */
const LABEL = { width: 200, height: 80 };

/**
 * Where the amounts of a line go. The height counts from zero, unless the changes would then be
 * too small to see. A line that never changes runs through the middle.
 */
export function plotted(plot: Box, values: readonly number[]): Point[] {
  const [lowest, most] = [Math.min(...values), Math.max(...values)];
  const least = lowest > 0 && lowest < most / 2 ? 0 : lowest;
  const [left, bottom] = [plot.x - plot.width / 2 + 24, plot.y + plot.height / 2 - MARGIN];
  const [across, up] = [plot.width - 48, plot.height - 2 * MARGIN];

  return values.map((value, index) => ({
    x: left + (index / (values.length - 1)) * across,
    y: bottom - (most === least ? 0.5 : (value - least) / (most - least)) * up
  }));
}

/** The line at the foot of a chart, with what its two ends stand for. */
export function drawAxis(stage: Stage, axis: Box, ends: readonly [string, string]): void {
  const [left, right] = [axis.x - axis.width / 2, axis.x + axis.width / 2];
  const top = axis.y - axis.height / 2;
  const half = { ...axis, y: axis.y + 6, width: axis.width / 2 - 12, height: axis.height - 12 };
  const size = sameSize(stage, ends, half, { size: 54 });

  stage.line(
    [
      { x: left, y: top },
      { x: right, y: top }
    ],
    1,
    stage.ground.ink,
    6
  );
  stage.words(ends[0], { ...half, x: left + half.width / 2 }, { size, align: 'left' });
  stage.words(ends[1], { ...half, x: right - half.width / 2 }, { size, align: 'right' });
}

/** Marks the points of a line, and writes the first, the highest and the last amount next to it. */
export function labelLine(
  stage: Stage,
  at: readonly Point[],
  values: readonly number[],
  drawn: number
): void {
  const last = at.length - 1;
  const { family } = stage.style.display;
  const places = labelPlaces(at, values.indexOf(Math.max(...values)));
  const amounts = [...places.keys()].map((index) => compact(values[index]!, stage.language));
  const size = sameSize(stage, amounts, LABEL, { size: 72, family });

  for (const [index, point] of at.entries()) {
    if (drawn < index / last - 0.001) continue;

    const place = places.get(index);

    stage.shape(oval(point.x, point.y, place ? 18 : 10), {
      fill: place ? stage.tint(1) : stage.ground.accent,
      solid: true
    });

    if (place)
      stage.words(compact(values[index]!, stage.language), place, {
        size,
        family,
        align: alignmentAt(index, last)
      });
  }
}

/** The outer amounts keep to the edges of the plot. */
function alignmentAt(index: number, last: number): 'left' | 'center' | 'right' {
  if (index === 0) return 'left';

  return index === last ? 'right' : 'center';
}

/** Where the amounts of a line are written: at both ends, and at the peak when it is clear of them. */
function labelPlaces(at: readonly Point[], peak: number): Map<number, Box> {
  const last = at.length - 1;
  const ends = [0, last].map((index): [number, Box] => [index, besideLine(at, index)]);
  const above = labelBox(at[peak]!, -1);
  const clear = ends.every(([, box]) => apartFrom(box, above));

  return new Map(clear ? [...ends, [peak, above]] : ends);
}

/** The side of a point, above or below, where less of the line passes through its amount. */
function besideLine(at: readonly Point[], index: number): Box {
  const [above, below] = [labelBox(at[index]!, -1), labelBox(at[index]!, 1)];

  return crossings(at, below) < crossings(at, above) ? below : above;
}

function labelBox({ x, y }: Point, side: 1 | -1): Box {
  const half = LABEL.width / 2;

  return { ...LABEL, x: Math.min(668 - half, Math.max(52 + half, x)), y: y + side * 66 };
}

const STEPS = 12;

/** How much of a line runs through a box, counted in small steps along it. */
function crossings(at: readonly Point[], box: Box): number {
  const steps = at.slice(1).flatMap((to, index) => {
    const from = at[index]!;

    return Array.from({ length: STEPS }, (_, step) => ({
      x: from.x + ((to.x - from.x) * step) / STEPS,
      y: from.y + ((to.y - from.y) * step) / STEPS
    }));
  });

  return steps.filter(
    ({ x, y }) => Math.abs(x - box.x) * 2 < box.width && Math.abs(y - box.y) * 2 < box.height
  ).length;
}

const apartFrom = (one: Box, other: Box) =>
  Math.abs(one.x - other.x) * 2 >= one.width + other.width ||
  Math.abs(one.y - other.y) * 2 >= one.height + other.height;
