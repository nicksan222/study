/** A picture with a ring around one detail of it, and a lens beside it that shows it enlarged. */

import { apart, FRAME } from '../../drawing/support/canvas.ts';
import { inset } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { pulse, settle } from '../../drawing/support/motion.ts';
import { at, oval, polygon, rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { fitted, MOUNT } from './picture-frames.ts';
import { between, LEFT, RIGHT, TOP } from './room.ts';

/** Pictures come in any colour, so what points at them is red on white, which shows on all. */
const POINTER = '#e0341c';

const MAGNIFIED = 2.2;

const LENS_RADIUS = 165;

/** How far the white edge of a ring goes past the radius it is drawn at. */
const RING_EDGE = 10;

/** When the detail is pointed at, in seconds, after a first look at the whole picture. */
export const LENS_FROM = 0.4;

/** The ring goes around exactly what the lens shows. */
const RING_RADIUS = LENS_RADIUS / MAGNIFIED;

/**
 * Where a picture and the lens over it go, between the top of the area and `bottom`. Under a wide
 * picture there is room for the lens. A tall one takes all the room, and the lens covers the corner
 * furthest from the detail.
 */
function placesFor(stage: Stage, picture: number, detail: Point, bottom: number) {
  const gap = 19;
  const reach = LENS_RADIUS + RING_EDGE;
  const highLens = TOP + reach;
  const lowLens = bottom - gap - reach;
  const wide = stage.proportions(picture) > 1.1;
  const room = between(TOP, wide ? lowLens - LENS_RADIUS - gap : bottom - 26);
  const low = wide || detail.y <= 0.5;

  return {
    mounted: fitted(stage, picture, inset(room, MOUNT)),
    lens: at(detail.x > 0.5 ? LEFT + reach : RIGHT - reach, low ? lowLens : highLens)
  };
}

/** Where a detail is on a mounted picture, moved inwards so that its ring stays on the picture. */
function ringPlace(mounted: Box, detail: Point): Point {
  const fromMiddle = (share: number, length: number) => {
    const most = Math.max(0, length / 2 - RING_RADIUS);

    return Math.min(most, Math.max(-most, (share - 0.5) * length));
  };

  return at(
    mounted.x + fromMiddle(detail.x, mounted.width),
    mounted.y + fromMiddle(detail.y, mounted.height)
  );
}

function drawRing({ canvas }: Stage, { x, y }: Point, radius: number): void {
  const strokes = [
    { colour: '#ffffff', width: 2 * RING_EDGE },
    { colour: POINTER, width: RING_EDGE }
  ];

  for (const { colour, width } of strokes) {
    canvas.strokeStyle = colour;
    canvas.lineWidth = width;
    canvas.stroke(new Path2D(oval(x, y, radius)));
  }
}

/** The beam that widens from the ring to the lens. What is inside the ring stays clear. */
function drawBeam({ canvas }: Stage, ring: Point, lens: Point): void {
  const length = Math.hypot(lens.x - ring.x, lens.y - ring.y);
  // One pixel at right angles to the beam, to find its corners on both sides of its middle.
  const sideways = at((ring.y - lens.y) / length, (lens.x - ring.x) / length);
  const beside = ({ x, y }: Point, by: number) => at(x + sideways.x * by, y + sideways.y * by);
  const everything = rectangle({ ...AREA, width: FRAME.width * 2, height: FRAME.height * 2 });
  const beam = polygon([
    beside(ring, RING_RADIUS),
    beside(lens, LENS_RADIUS),
    beside(lens, -LENS_RADIUS),
    beside(ring, -RING_RADIUS)
  ]);

  apart(canvas, () => {
    // Filled by the even-odd rule, the oval is a hole in the rectangle around it.
    canvas.clip(new Path2D(everything + oval(ring.x, ring.y, RING_RADIUS)), 'evenodd');
    canvas.fillStyle = '#ffffff80';
    canvas.fill(new Path2D(beam));
  });
}

/** The detail, enlarged inside a ring of its own. */
function drawLens(
  stage: Stage,
  lens: Point,
  { picture, mounted, detail }: { picture: number; mounted: Box; detail: Point }
): void {
  const across = 2 * LENS_RADIUS;
  const zoom = (MAGNIFIED * Math.min(mounted.width, mounted.height)) / across;

  drawRing(stage, lens, LENS_RADIUS);
  apart(stage.canvas, () => {
    stage.canvas.clip(new Path2D(oval(lens.x, lens.y, LENS_RADIUS)));
    stage.picture(
      picture,
      { ...lens, width: across, height: across },
      { focus: detail, zoom: Math.max(1, zoom) }
    );
  });
}

/**
 * Shows a picture between the top of the area and `bottom`, then finds the detail: the ring closes
 * in on it while the lens grows. `detail` is given in shares of the picture's width and height.
 */
export function drawUnderLens(stage: Stage, picture: number, detail: Point, bottom: number): void {
  const { mounted, lens } = placesFor(stage, picture, detail, bottom);
  const ring = ringPlace(mounted, detail);
  const { time } = stage.moment;
  const found = settle((time - LENS_FROM) / 0.6);
  const breathing = 7 * stage.awake * pulse(time, { every: 1.6 });

  stage.surface(inset(mounted, -MOUNT), stage.style.sheet, true);
  stage.picture(picture, mounted, { zoom: 1 });

  if (found <= 0) return;

  apart(stage.canvas, () => {
    stage.canvas.globalAlpha *= found;
    drawBeam(stage, ring, lens);
    drawRing(stage, ring, RING_RADIUS * (2 - found) + breathing);
    stage.zoom(lens, 0.6 + 0.4 * found);
    drawLens(stage, lens, { picture, mounted, detail });
  });
}
