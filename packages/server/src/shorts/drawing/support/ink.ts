import type { Options } from 'roughjs/bin/core.js';
import { RoughGenerator } from 'roughjs/bin/generator.js';

import { apart, FRAME } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import { slantingStrokes } from './outline.ts';

/** One shape to make, with the colours around it that a technique may need. */
export interface Mark {
  readonly outline: string;
  readonly fill?: string | undefined;
  readonly line?: string | undefined;
  readonly width?: number | undefined;
  /** Hides what is behind it, even in a technique that only draws lines. */
  readonly solid?: boolean | undefined;
  /** Coloured in completely, which only suits a drawing that nothing is written on. */
  readonly full?: boolean | undefined;
  readonly ink: string;
  readonly background: string;
  /** Changes a few times a second, so hand-drawn lines stay alive. */
  readonly beat: number;
}

/** The line around a shape in a technique that draws in light lines, where the fill is only a wash. */
export const lightLine = ({ line, full, fill, ink }: Mark): string =>
  line ?? (full ? ink : (fill ?? ink));

/** Hides what is behind the shape. */
export function cover(canvas: Canvas2D, mark: Mark): void {
  canvas.fillStyle = mark.background;
  canvas.fill(new Path2D(mark.outline));
}

/** A thin layer of colour over the shape. */
export function wash(
  canvas: Canvas2D,
  mark: Mark,
  colour: string,
  strength: number,
  blend: GlobalCompositeOperation = 'source-over'
): void {
  apart(canvas, () => {
    canvas.globalCompositeOperation = blend;
    canvas.globalAlpha *= strength;
    canvas.fillStyle = colour;
    canvas.fill(new Path2D(mark.outline));
  });
}

const HATCH_GAP = 26;

/** Strokes over the whole frame, for a shape to be cut from. Made when first needed. */
let hatching: Path2D | undefined;

/** Faint slanting strokes over the shape. */
export function hatch(
  canvas: Canvas2D,
  mark: Mark,
  colour: string,
  width: number,
  blend: GlobalCompositeOperation = 'source-over'
) {
  const strokes = (hatching ??= new Path2D(slantingStrokes(FRAME, HATCH_GAP)));

  apart(canvas, () => {
    canvas.clip(new Path2D(mark.outline));
    canvas.globalAlpha *= 0.3;
    canvas.globalCompositeOperation = blend;
    stroke(canvas, strokes, colour, width);
  });
}

export function stroke(canvas: Canvas2D, path: Path2D, colour: string, width: number): void {
  canvas.strokeStyle = colour;
  canvas.lineWidth = width;
  canvas.lineCap = 'round';
  canvas.lineJoin = 'round';
  canvas.stroke(path);
}

/** One path of a hand-drawn shape: its outline, or the strokes that fill it. */
interface Sketched {
  readonly path: Path2D;
  readonly fills: boolean;
}

const sketcher = new RoughGenerator();

/** Shapes come back frame after frame, and making one takes long. */
const sketches = new Map<string, readonly Sketched[]>();

const MOST_SKETCHES = 600;

/** Draws the shape with wandering hand-drawn lines. */
export function sketch(
  canvas: Canvas2D,
  mark: Mark,
  options: Options,
  colour: string,
  width: number
): void {
  for (const { path, fills } of sketched(mark, options))
    stroke(canvas, path, colour, fills ? (options.fillWeight ?? 2) : width);
}

function sketched(mark: Mark, options: Options): readonly Sketched[] {
  const key = [mark.beat, options.roughness, options.bowing, options.fill, mark.outline].join('|');
  const known = sketches.get(key);

  if (known) return known;

  if (sketches.size >= MOST_SKETCHES) sketches.clear();

  const drawing = sketcher.path(mark.outline, {
    ...options,
    seed: mark.beat + 1,
    preserveVertices: true
  });
  const made = drawing.sets.map((set) => ({
    path: new Path2D(sketcher.opsToPath(set, 1)),
    fills: set.type !== 'path'
  }));

  sketches.set(key, made);

  return made;
}
