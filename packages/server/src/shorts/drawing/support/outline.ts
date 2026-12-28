/** Outlines as SVG path data, which both canvases and the hand-drawn line renderer understand. */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A rectangle given by its centre. */
export interface Box extends Point {
  readonly width: number;
  readonly height: number;
}

export function rectangle({ x, y, width, height }: Box, corner = 0): string {
  const [left, top] = [x - width / 2, y - height / 2];
  const r = Math.min(corner, width / 2, height / 2);

  if (r <= 0) return `M${left} ${top}h${width}v${height}h${-width}Z`;

  const [across, down] = [width - 2 * r, height - 2 * r];

  return (
    `M${left + r} ${top}h${across}a${r} ${r} 0 0 1 ${r} ${r}v${down}a${r} ${r} 0 0 1 ${-r} ${r}` +
    `h${-across}a${r} ${r} 0 0 1 ${-r} ${-r}v${-down}a${r} ${r} 0 0 1 ${r} ${-r}Z`
  );
}

export function oval(x: number, y: number, across: number, down = across): string {
  return `M${x - across} ${y}a${across} ${down} 0 1 0 ${2 * across} 0a${across} ${down} 0 1 0 ${-2 * across} 0Z`;
}

export function polygon(points: readonly Point[]): string {
  return `${trail(points)}Z`;
}

/** An open line through the points. */
export function trail(points: readonly Point[]): string {
  return points.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x} ${y}`).join('');
}

/** A slice of a disc between two angles, in turns clockwise from the top; a ring when `hole` is set. */
export function slice(centre: Point, radius: number, from: number, to: number, hole = 0): string {
  const end = Math.min(to, from + 0.9999);
  const large = end - from > 0.5 ? 1 : 0;
  const [a, b] = [around(centre, radius, from), around(centre, radius, end)];

  if (!hole)
    return `M${centre.x} ${centre.y}L${a.x} ${a.y}A${radius} ${radius} 0 ${large} 1 ${b.x} ${b.y}Z`;

  const [c, d] = [around(centre, hole, end), around(centre, hole, from)];

  return (
    `M${a.x} ${a.y}A${radius} ${radius} 0 ${large} 1 ${b.x} ${b.y}` +
    `L${c.x} ${c.y}A${hole} ${hole} 0 ${large} 0 ${d.x} ${d.y}Z`
  );
}

/** The point on a circle at an angle in turns, clockwise from the top. */
export function around(centre: Point, radius: number, turn: number): Point {
  const angle = (turn - 0.25) * Math.PI * 2;

  return { x: centre.x + Math.cos(angle) * radius, y: centre.y + Math.sin(angle) * radius };
}

/** A burst with `spikes` points, for something loud. */
export function burst(centre: Point, outer: number, inner: number, spikes: number): string {
  return polygon(
    Array.from({ length: spikes * 2 }, (_, index) =>
      around(centre, index % 2 ? inner : outer, index / (spikes * 2))
    )
  );
}

export function inset(box: Box, across: number, down = across): Box {
  return { ...box, width: box.width - 2 * across, height: box.height - 2 * down };
}

/** Divides a box into rows of equal height, no taller than `tallest`, kept together at its middle. */
export function rows(area: Box, count: number, gap: number, tallest = Infinity): Box[] {
  const height = Math.min(tallest, (area.height - gap * (count - 1)) / count);
  const top = area.y - (height * count + gap * (count - 1)) / 2;

  return Array.from({ length: count }, (_, index) => ({
    x: area.x,
    y: top + height / 2 + index * (height + gap),
    width: area.width,
    height
  }));
}

/** Divides a box into columns of equal width. */
export function columns(area: Box, count: number, gap: number): Box[] {
  const width = (area.width - gap * (count - 1)) / count;
  const left = area.x - area.width / 2;

  return Array.from({ length: count }, (_, index) => ({
    x: left + width / 2 + index * (width + gap),
    y: area.y,
    width,
    height: area.height
  }));
}

/** Splits a box in two: the part above (or left of) `share` of it, and the rest. */
export function split(area: Box, share: number, gap = 0, side: 'down' | 'across' = 'down') {
  const [length, other] = side === 'down' ? ['height', 'width'] : (['width', 'height'] as const);
  const axis = side === 'down' ? 'y' : 'x';
  const room = area[length as 'height'] - gap;
  const start = area[axis] - area[length as 'height'] / 2;
  const first = room * share;
  const part = (centre: number, size: number) =>
    ({ ...area, [axis]: centre, [length]: size, [other]: area[other as 'width'] }) as Box;

  return [
    part(start + first / 2, first),
    part(start + first + gap + (room - first) / 2, room - first)
  ] as const;
}
