import { apart, FRAME } from '../support/canvas.ts';
import type { Canvas2D } from '../support/canvas.ts';
import { hatch, sketch, stroke } from '../support/ink.ts';
import type { Mark } from '../support/ink.ts';
import { settle, sway } from '../support/motion.ts';
import { at, outlineFrom, oval } from '../support/outline.ts';
import type { Point } from '../support/outline.ts';
import { outlinedSleeve } from '../support/sleeve.ts';
import type { Limb } from '../support/sleeve.ts';
import type { Stage } from '../support/stage.ts';
import type { Ground } from '../support/style.ts';
import { shifted } from '../support/transition.ts';
import type { Change } from '../support/transition.ts';
import type { Technique, TitlePlace } from './technique.strategy.ts';

const { width, height } = FRAME;

/** Inked and coloured in by hand, in a notebook. */
export class PenTechnique implements Technique {
  readonly coversWithFill = true;

  readonly lightLines = false;

  mark(canvas: Canvas2D, mark: Mark): void {
    const { line = mark.ink, width: thickness = 4.5 } = mark;

    if (mark.fill) colourIn(canvas, mark, mark.fill);

    sketch(canvas, mark, { roughness: 1.5, bowing: 1.2 }, line, thickness);
  }

  backdrop(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
    drawRuledLines(canvas, ground);
    drawTwigShadow(canvas, ground, index, time);
  }

  /** The wire that holds the notebook together along the top. */
  surround(canvas: Canvas2D, ground: Ground): void {
    for (let x = 30; x < width; x += 44) drawRing(canvas, ground, at(x, 32));
  }

  /** A highlighter pulled across the foot of the last line. */
  titleMark({ canvas, moment, style }: Stage, { left, width, under }: TitlePlace): void {
    const drawn = settle(moment.time / 0.6);

    apart(canvas, () => {
      canvas.globalCompositeOperation = 'multiply';
      canvas.fillStyle = style.tints[0];
      canvas.fillRect(left - 12, under - 44, (width + 24) * drawn, 36);
    });
  }

  sleeve(limb: Limb, cloth: string, { ground }: Stage): void {
    outlinedSleeve(limb, cloth, ground.ink);
  }

  /** The page is lifted and turned over the top, and its shadow fades from the next one. */
  transition({ canvas, progress, leaving, arriving }: Change): void {
    const lifted = settle(progress) * height;

    arriving();
    canvas.fillStyle = `rgb(30 40 70 / ${0.25 * (1 - progress)})`;
    canvas.fillRect(0, 0, width, height);
    shifted(canvas, 0, -lifted, leaving);
  }
}

function colourIn(canvas: Canvas2D, mark: Mark, colour: string): void {
  const loose = !mark.solid && !mark.full;

  apart(canvas, () => {
    // The colour never quite meets the line, as when someone fills in their own drawing.
    if (loose) canvas.translate(7, 7);

    canvas.fillStyle = colour;
    canvas.fill(new Path2D(mark.outline));

    if (loose) hatch(canvas, mark, colour, 16, 'multiply');
  });
}

/** The lines to write on, and the margin down the left side. */
function drawRuledLines(canvas: Canvas2D, { accent }: Ground): void {
  canvas.fillStyle = '#d3e0f4';

  for (let y = 118; y < height; y += 58) canvas.fillRect(0, y, width, 2);

  canvas.fillStyle = `${accent}59`;
  canvas.fillRect(24, 0, 3, height);
}

/** One hole in the page, and the wire that comes out of it and bends back over the top edge. */
function drawRing(canvas: Canvas2D, { ink }: Ground, hole: Point): void {
  const { x, y } = hole;
  const wire = outlineFrom(hole)
    .bend({ leaving: at(x - 12, y - 10), arriving: at(x - 10, 4), to: at(x + 2, -8) })
    .open();

  canvas.fillStyle = `${ink}4d`;
  canvas.fill(new Path2D(oval(x, y, 9)));
  stroke(canvas, new Path2D(wire), '#6f7690', 5);
}

/** A leaf that points left, with its stem at 0, 0. */
const LEAF = leafOutline();

function leafOutline(): string {
  const [stem, tip] = [at(0, 0), at(-150, -20)];

  return outlineFrom(stem)
    .curve({ towards: at(-60, -60), to: tip })
    .curve({ towards: at(-80, 40), to: stem })
    .closed();
}

/** The shadow of a twig by the window, moving in the wind. Every other page has it on the left. */
function drawTwigShadow(canvas: Canvas2D, { ink }: Ground, index: number, time: number): void {
  const onLeft = index % 2 === 1;

  apart(canvas, () => {
    canvas.translate(onLeft ? 0 : width, 620);
    canvas.scale(onLeft ? -1 : 1, 1);
    canvas.rotate(0.05 * sway(time, { every: 5.5, seed: index }));
    canvas.fillStyle = `${ink}0d`;

    for (let leaf = 0; leaf < 6; leaf++) drawLeaf(canvas, leaf, time);
  });
}

/** Each leaf sits higher up the twig than the one before, and they point up and down in turn. */
function drawLeaf(canvas: Canvas2D, leaf: number, time: number): void {
  const angle = leaf % 2 ? 0.5 : -0.9;
  const fluttering = 0.09 * sway(time, { every: 3.4, seed: leaf });

  apart(canvas, () => {
    canvas.translate(-20 - leaf * 26, -leaf * 74);
    canvas.rotate(angle + fluttering);
    canvas.fill(new Path2D(LEAF));
  });
}
