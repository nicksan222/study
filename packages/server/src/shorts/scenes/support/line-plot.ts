import { apart } from '../../drawing/support/canvas.ts';
import { columns } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { compact } from '../../drawing/support/numbers.ts';
import { at, oval, polygon } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { LEFT, RIGHT } from './room.ts';
import { sameSize } from './same-size.ts';
import { faint } from './waiting.ts';

/** The room kept above and below a line for the amounts written next to it. */
const MARGIN = 112;

/** The room kept on both sides of a line for the dots at its ends. */
const SIDE_MARGIN = 24;

/** The room of one amount, wide enough for "123,5 Mln". */
const LABEL = { width: 200, height: 80 };

/** From a point of the line to the middle of the amount above or below it. */
const LABEL_DISTANCE = 66;

/**
 * Where the amounts of a line go. The height counts from zero, unless the changes would then be
 * too small to see. A line that never changes runs through the middle.
 */
export function plotted(plot: Box, values: readonly number[]): Point[] {
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  const base = lowest > 0 && lowest < highest / 2 ? 0 : lowest;
  const left = plot.x - plot.width / 2 + SIDE_MARGIN;
  const bottom = plot.y + plot.height / 2 - MARGIN;
  const width = plot.width - 2 * SIDE_MARGIN;
  const height = plot.height - 2 * MARGIN;

  return values.map((value, index) => {
    const along = index / (values.length - 1);
    const up = highest === base ? 0.5 : (value - base) / (highest - base);

    return at(left + along * width, bottom - up * height);
  });
}

/** The line at the foot of a chart, with what its two ends stand for. */
export function drawAxis(stage: Stage, axis: Box, ends: readonly [string, string]): void {
  const top = axis.y - axis.height / 2;
  const [left, right] = [axis.x - axis.width / 2, axis.x + axis.width / 2];
  const underLine = { ...axis, y: axis.y + 6, height: axis.height - 12 };
  const [first, last] = columns(underLine, 2, { gap: 24 }) as [Box, Box];
  const size = sameSize(stage, ends, first, { size: 54 });

  stage.line([at(left, top), at(right, top)], 1, stage.ground.ink, 6);
  stage.words(ends[0], first, { size, align: 'left' });
  stage.words(ends[1], last, { size, align: 'right' });
}

/** Shades what is between a line and the `floor` of its plot, as far as the line is drawn. */
export function shadeUnder(
  stage: Stage,
  line: readonly Point[],
  floor: number,
  drawn: number
): void {
  const { canvas } = stage;
  const start = line[0]!.x;
  const end = line.at(-1)!.x;

  apart(canvas, () => {
    canvas.beginPath();
    canvas.rect(0, 0, start + (end - start) * drawn, floor);
    canvas.clip();
    faint(stage, polygon([at(start, floor), ...line, at(end, floor)]));
  });
}

/** Marks the points of a line, and writes the first, the highest and the last amount next to it. */
export function labelLine(
  stage: Stage,
  line: readonly Point[],
  values: readonly number[],
  drawn: number
): void {
  const last = line.length - 1;
  const { family } = stage.style.display;
  const amounts = values.map((value) => compact(value, stage.language));
  const places = labelPlaces(line, values.indexOf(Math.max(...values)));
  const written = [...places.keys()].map((index) => amounts[index]!);
  const size = sameSize(stage, written, LABEL, { size: 72, family });

  for (const [index, point] of line.entries()) {
    const reached = drawn >= index / last - 0.001;

    if (!reached) break;

    const place = places.get(index);

    stage.shape(oval(point.x, point.y, place ? 18 : 10), {
      fill: place ? stage.tint(1) : stage.ground.accent,
      solid: true
    });

    if (place)
      stage.words(amounts[index]!, place, { size, family, align: alignmentAt(index, last) });
  }
}

/** The outer amounts keep to the edges of the plot. */
function alignmentAt(index: number, last: number): 'left' | 'center' | 'right' {
  if (index === 0) return 'left';

  return index === last ? 'right' : 'center';
}

/**
 * Where amounts are written, by the index of their point: at both ends, and at the peak when it is
 * clear of them.
 */
function labelPlaces(line: readonly Point[], peak: number): Map<number, Box> {
  const last = line.length - 1;
  const first = clearerSide(line, line[0]!);
  const final = clearerSide(line, line[last]!);
  const highest = labelBox(line[peak]!, 'above');
  const places = new Map([
    [0, first],
    [last, final]
  ]);

  if (!overlapping(first, highest) && !overlapping(final, highest)) places.set(peak, highest);

  return places;
}

/** The side of a point, above or below, where less of the line passes through its amount. */
function clearerSide(line: readonly Point[], point: Point): Box {
  const above = labelBox(point, 'above');
  const below = labelBox(point, 'below');

  return crossings(line, below) < crossings(line, above) ? below : above;
}

/** The room of an amount next to a point, moved sideways where it would leave the area. */
function labelBox({ x, y }: Point, side: 'above' | 'below'): Box {
  const half = LABEL.width / 2;

  return {
    ...LABEL,
    x: Math.min(RIGHT - half, Math.max(LEFT + half, x)),
    y: side === 'above' ? y - LABEL_DISTANCE : y + LABEL_DISTANCE
  };
}

/** How many small steps are taken along the line from one point to the next. */
const STEPS = 12;

/** How much of a line runs through a box, counted in small steps along it. */
function crossings(line: readonly Point[], box: Box): number {
  const steps = line.slice(1).flatMap((to, index) => {
    const from = line[index]!;

    return Array.from({ length: STEPS }, (_, step) =>
      at(from.x + ((to.x - from.x) * step) / STEPS, from.y + ((to.y - from.y) * step) / STEPS)
    );
  });

  return steps.filter((step) => overlapping(box, { ...step, width: 0, height: 0 })).length;
}

const overlapping = (one: Box, other: Box) =>
  Math.abs(one.x - other.x) * 2 < one.width + other.width &&
  Math.abs(one.y - other.y) * 2 < one.height + other.height;
