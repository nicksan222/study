import type { Options } from 'roughjs/bin/core.js';
import { RoughGenerator } from 'roughjs/bin/generator.js';

import { apart, FRAME } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';

/** How the shapes of a style are made. */
export type Technique = 'paper' | 'chalk' | 'flat' | 'pen' | 'draft';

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

const sketcher = new RoughGenerator();

const sketches = new Map<string, readonly { path: Path2D; filled: boolean }[]>();

const MOST_SKETCHES = 600;

const HATCH_GAP = 26;

export const techniques: Record<Technique, (canvas: Canvas2D, mark: Mark) => void> = {
  paper(canvas, mark) {
    const path = new Path2D(mark.outline);

    if (mark.fill) {
      for (const [drop, shadow] of [
        [12, '#0b13301f'],
        [5, '#0b13302e']
      ] as const)
        apart(canvas, () => {
          canvas.translate(0, drop);
          canvas.fillStyle = shadow;
          canvas.fill(path);
        });

      canvas.fillStyle = mark.fill;
      canvas.fill(path);
      // Light catches the upper edge of the paper.
      apart(canvas, () => {
        canvas.clip(path);
        canvas.translate(0, 2);
        stroke(canvas, path, '#ffffff52', 4);
      });
    }

    if (mark.line) stroke(canvas, path, mark.line, mark.width ?? 7);
  },
  flat(canvas, mark) {
    const path = new Path2D(mark.outline);

    if (mark.fill) {
      canvas.fillStyle = mark.fill;
      canvas.fill(path);
    }

    if (mark.line) stroke(canvas, path, mark.line, mark.width ?? 10);
  },
  pen(canvas, mark) {
    if (mark.fill) {
      canvas.save();

      // The colour never quite meets the line, as when someone fills in their own drawing.
      if (!mark.solid && !mark.full) canvas.translate(7, 7);

      canvas.fillStyle = mark.fill;
      canvas.fill(new Path2D(mark.outline));

      if (!mark.solid && !mark.full) hatch(canvas, mark, mark.fill, 0.3, 16, 'multiply');

      canvas.restore();
    }

    sketch(canvas, mark, { roughness: 1.5, bowing: 1.2 }, mark.line ?? mark.ink, mark.width ?? 4.5);
  },
  chalk(canvas, mark) {
    const colour = mark.line ?? (mark.full ? mark.ink : (mark.fill ?? mark.ink));
    const width = mark.width ?? 6;

    if (mark.fill) {
      cover(canvas, mark);
      wash(canvas, mark, mark.fill, mark.full ? 0.72 : 0.17);
    }

    // Chalk rubbed on with its side, faint enough to write over.
    if (mark.fill && !mark.solid)
      apart(canvas, () => {
        canvas.globalAlpha *= mark.full ? 0.5 : 0.2;
        sketch(
          canvas,
          mark,
          { roughness: 2.1, fill: mark.fill!, fillStyle: 'hachure', hachureGap: 17, fillWeight: 5 },
          colour,
          width
        );
      });

    sketch(canvas, mark, { roughness: 2.1, bowing: 1.4 }, colour, width);
  },
  draft(canvas, mark) {
    if (mark.fill) {
      cover(canvas, mark);

      if (mark.full) wash(canvas, mark, mark.fill, 0.86);
      // Added as light, since yellow laid over blue turns to mud.
      else wash(canvas, mark, mark.fill, 0.24, 'screen');

      // Cut parts are hatched in a technical drawing.
      if (!mark.solid && !mark.full) hatch(canvas, mark, mark.fill, 0.3, 2);
    }

    const colour = mark.line ?? (mark.full ? mark.ink : (mark.fill ?? mark.ink));

    stroke(canvas, new Path2D(mark.outline), colour, mark.width ?? 5);
  }
};

/** Whether what is written on a filled shape sits on that colour, or on the background behind it. */
export const coversWithFill: Record<Technique, boolean> = {
  paper: true,
  flat: true,
  pen: true,
  chalk: false,
  draft: false
};

function cover(canvas: Canvas2D, mark: Mark): void {
  canvas.fillStyle = mark.background;
  canvas.fill(new Path2D(mark.outline));
}

/** A thin layer of colour over the shape. */
function wash(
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

/** Slanting strokes over the whole frame, for a shape to be cut from. */
const slanted = () => {
  let strokes = '';

  for (let x = -FRAME.height; x < FRAME.width; x += HATCH_GAP)
    strokes += `M${x} ${FRAME.height}L${x + FRAME.height} 0`;

  return new Path2D(strokes);
};

let hatching: Path2D | undefined;

function hatch(
  canvas: Canvas2D,
  mark: Mark,
  colour: string,
  strength: number,
  width: number,
  blend: GlobalCompositeOperation = 'source-over'
) {
  hatching ??= slanted();

  const strokes = hatching;

  apart(canvas, () => {
    canvas.clip(new Path2D(mark.outline));
    canvas.globalAlpha *= strength;
    canvas.globalCompositeOperation = blend;
    stroke(canvas, strokes, colour, width);
  });
}

function stroke(canvas: Canvas2D, path: Path2D, colour: string, width: number): void {
  canvas.strokeStyle = colour;
  canvas.lineWidth = width;
  canvas.lineCap = 'round';
  canvas.lineJoin = 'round';
  canvas.stroke(path);
}

/** Draws the shape with wandering hand-drawn lines. */
function sketch(
  canvas: Canvas2D,
  mark: Mark,
  options: Options,
  colour: string,
  width: number
): void {
  for (const { path, filled } of sketched(mark, options))
    stroke(canvas, path, colour, filled ? (options.fillWeight ?? 2) : width);
}

function sketched(mark: Mark, options: Options): readonly { path: Path2D; filled: boolean }[] {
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
    filled: set.type !== 'path'
  }));

  sketches.set(key, made);

  return made;
}
