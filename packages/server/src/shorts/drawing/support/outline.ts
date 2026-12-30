/**
 * Outlines, for the canvas to fill and the hand-drawn lines to follow. They end up as SVG path data,
 * which is only written here: everywhere else a drawing names its points and joins them with
 * `outlineFrom`, or takes a ready shape such as `oval`.
 */

import type { Box } from './layout.ts';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export const at = (x: number, y: number): Point => ({ x, y });

type Side =
  | { readonly kind: 'line'; readonly to: Point }
  | { readonly kind: 'curve'; readonly to: Point; readonly towards: Point }
  | { readonly kind: 'bend'; readonly to: Point; readonly leaving: Point; readonly arriving: Point }
  | {
      readonly kind: 'arc';
      readonly to: Point;
      readonly across: number;
      readonly down: number;
      readonly long: boolean;
    };

/** The same place on the other side of the upright line through 0. */
const mirror = ({ x, y }: Point) => at(-x, y);

/** A side drawn the other way round on the other side of that line, so it ends where it started. */
function reflected(side: Side, to: Point): Side {
  switch (side.kind) {
    case 'curve':
      return { ...side, towards: mirror(side.towards), to };
    case 'bend':
      return { ...side, leaving: mirror(side.arriving), arriving: mirror(side.leaving), to };
    default:
      return { ...side, to };
  }
}

function pathData(side: Side): string {
  const { x, y } = side.to;

  switch (side.kind) {
    case 'line':
      return `L${x} ${y}`;
    case 'curve':
      return `Q${side.towards.x} ${side.towards.y} ${x} ${y}`;
    case 'bend':
      return `C${side.leaving.x} ${side.leaving.y} ${side.arriving.x} ${side.arriving.y} ${x} ${y}`;
    case 'arc':
      return `A${side.across} ${side.down} 0 ${side.long ? 1 : 0} 1 ${x} ${y}`;
  }
}

/** An outline drawn from point to point, like with a pencil that stays on the paper. */
class Outline {
  constructor(
    private readonly start: Point,
    private readonly sides: readonly Side[] = []
  ) {}

  private with(...sides: readonly Side[]): Outline {
    return new Outline(this.start, [...this.sides, ...sides]);
  }

  /** Goes straight to a point. */
  line(to: Point): Outline {
    return this.with({ kind: 'line', to });
  }

  /** Bends towards one point on the way to another, without touching the first. */
  curve({ towards, to }: { towards: Point; to: Point }): Outline {
    return this.with({ kind: 'curve', towards, to });
  }

  /** Leaves in the direction of one point and arrives from the direction of another, like an S. */
  bend({ leaving, arriving, to }: { leaving: Point; arriving: Point; to: Point }): Outline {
    return this.with({ kind: 'bend', leaving, arriving, to });
  }

  /** Follows an oval clockwise: at most half of it, or the `long` way round for more than that. */
  arc({
    across,
    down = across,
    long = false,
    to
  }: {
    across: number;
    down?: number;
    long?: boolean;
    to: Point;
  }): Outline {
    return this.with({ kind: 'arc', across, down, long, to });
  }

  /**
   * Crosses to the other side of the upright line through 0, bending `towards` a point if one is
   * given, and draws there what has been drawn so far, back to the height it started at.
   */
  mirrored({ towards }: { towards?: Point } = {}): Outline {
    const points = [this.start, ...this.sides.map(({ to }) => to)];
    const across = mirror(points.at(-1)!);
    const back = this.sides.map((side, index) => reflected(side, mirror(points[index]!)));
    const crossed = towards ? this.curve({ towards, to: across }) : this.line(across);

    return (across.x === 0 ? this : crossed).with(...back.toReversed());
  }

  /** The outline as it is, for a line. */
  open(): string {
    return `M${this.start.x} ${this.start.y}${this.sides.map(pathData).join('')}`;
  }

  /** The outline led back to where it started, for a shape. */
  closed(): string {
    return `${this.open()}Z`;
  }
}

export const outlineFrom = (start: Point) => new Outline(start);

/** A line `width` wide that hangs `sag` below its ends, or rises above them if that is negative. */
export const bow = (middle: Point, width: number, sag: number) =>
  outlineFrom(at(middle.x - width / 2, middle.y))
    .curve({
      towards: at(middle.x, middle.y + sag),
      to: at(middle.x + width / 2, middle.y)
    })
    .open();

/** Clockwise from the top left, with its corners rounded by up to `corner`. */
export function rectangle({ x, y, width, height }: Box, corner = 0): string {
  const [left, top] = [x - width / 2, y - height / 2];
  const round = Math.min(corner, width / 2, height / 2);

  if (round <= 0) return `M${left} ${top}h${width}v${height}h${-width}Z`;

  const [across, down] = [width - 2 * round, height - 2 * round];
  const bend = (right: number, below: number) => `a${round} ${round} 0 0 1 ${right} ${below}`;

  return [
    `M${left + round} ${top}`,
    `h${across}${bend(round, round)}`,
    `v${down}${bend(-round, round)}`,
    `h${-across}${bend(-round, -round)}`,
    `v${-down}${bend(round, -round)}Z`
  ].join('');
}

/** `across` and `down` are how far it reaches from its middle. */
export function oval(x: number, y: number, across: number, down = across): string {
  const halfwayRound = (sideways: number) => `a${across} ${down} 0 1 0 ${sideways} 0`;

  return `M${x - across} ${y}${halfwayRound(2 * across)}${halfwayRound(-2 * across)}Z`;
}

export function polygon(points: readonly Point[]): string {
  return `${trail(points)}Z`;
}

/** An open line through the points. */
export function trail(points: readonly Point[]): string {
  return points.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x} ${y}`).join('');
}

/** The point on a circle at an angle in turns, clockwise from the top. */
export function around(centre: Point, radius: number, turn: number): Point {
  const angle = (turn - 0.25) * Math.PI * 2;

  return at(centre.x + Math.cos(angle) * radius, centre.y + Math.sin(angle) * radius);
}

/** An arc that ends where it starts is not drawn at all, so a whole ring stops just short of it. */
const WHOLE_TURN = 0.9999;

/** A slice of a ring with a hole of radius `hole`, between two turns clockwise from the top. */
export function slice(
  centre: Point,
  radius: number,
  from: number,
  to: number,
  hole: number
): string {
  const end = Math.min(to, from + WHOLE_TURN);
  const pastHalf = end - from > 0.5 ? 1 : 0;
  const outerStart = around(centre, radius, from);
  const outerEnd = around(centre, radius, end);
  const innerEnd = around(centre, hole, end);
  const innerStart = around(centre, hole, from);
  const [clockwise, back] = [1, 0];

  return [
    `M${outerStart.x} ${outerStart.y}`,
    `A${radius} ${radius} 0 ${pastHalf} ${clockwise} ${outerEnd.x} ${outerEnd.y}`,
    `L${innerEnd.x} ${innerEnd.y}`,
    `A${hole} ${hole} 0 ${pastHalf} ${back} ${innerStart.x} ${innerStart.y}Z`
  ].join('');
}

/** A burst with `spikes` points, for something loud. */
export function burst(centre: Point, outer: number, inner: number, spikes: number): string {
  const corners = spikes * 2;

  return polygon(
    Array.from({ length: corners }, (_, corner) => {
      const isTip = corner % 2 === 0;

      return around(centre, isTip ? outer : inner, corner / corners);
    })
  );
}

/** Parallel strokes that rise to the right at 45 degrees and cover a sheet with its corner at 0, 0. */
export function slantingStrokes(sheet: { width: number; height: number }, gap: number): string {
  let strokes = '';

  for (let foot = -sheet.height; foot < sheet.width; foot += gap)
    strokes += trail([at(foot, sheet.height), at(foot + sheet.height, 0)]);

  return strokes;
}
