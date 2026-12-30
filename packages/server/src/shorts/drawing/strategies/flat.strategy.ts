import { FRAME } from '../support/canvas.ts';
import type { Canvas2D } from '../support/canvas.ts';
import { stroke } from '../support/ink.ts';
import type { Mark } from '../support/ink.ts';
import { at, oval, polygon } from '../support/outline.ts';
import { outlinedSleeve } from '../support/sleeve.ts';
import type { Limb } from '../support/sleeve.ts';
import type { Stage } from '../support/stage.ts';
import type { Ground } from '../support/style.ts';
import type { Change } from '../support/transition.ts';
import type { Technique } from './technique.strategy.ts';

const { width, height } = FRAME;

/** What a scene may have behind it, taking turns. Each runs off the frame and slowly grows. */
const backdrops = [discOutline, slopeOutline, halftoneOutline] as const;

/** Printed in flat blocks of colour. */
export class FlatTechnique implements Technique {
  readonly coversWithFill = true;

  readonly lightLines = false;

  mark(canvas: Canvas2D, { outline, fill, line, width: thickness = 10 }: Mark): void {
    const path = new Path2D(outline);

    if (fill) {
      canvas.fillStyle = fill;
      canvas.fill(path);
    }

    if (line) stroke(canvas, path, line, thickness);
  }

  backdrop(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
    const outline = backdrops[index % backdrops.length]!;

    canvas.fillStyle = `${ground.ink}14`;
    canvas.fill(outline(time));
  }

  sleeve(limb: Limb, cloth: string, stage: Stage): void {
    const [dark] = stage.style.on;

    outlinedSleeve(limb, cloth, `${dark}40`);
  }

  /** Two blocks of colour rise through the frame, and the scene changes behind them. */
  transition({ canvas, style, progress, leaving, arriving }: Change): void {
    const [second, first] = style.tints;
    // A block starts just below the frame and ends above it, having passed through all of it.
    const topOfBlock = (delay: number) => {
      const risen = Math.max(0, progress * 1.25 - delay);

      return height * (1 - 2 * risen);
    };

    if (progress < 0.5) leaving();
    else arriving();

    canvas.fillStyle = first;
    canvas.fillRect(0, topOfBlock(0), width, height);
    canvas.fillStyle = second;
    canvas.fillRect(0, topOfBlock(0.12), width, height * 0.9);
  }
}

/** A disc that fills the bottom right corner. */
function discOutline(time: number): Path2D {
  return new Path2D(oval(650, 1090, 430 + time * 5));
}

/** Ground that slopes down to the right. */
function slopeOutline(time: number): Path2D {
  const topLeft = at(0, 760 - time * 5);
  const topRight = at(width, 1080);

  return new Path2D(polygon([topLeft, topRight, at(width, height), at(0, height)]));
}

/** Printed dots in staggered rows, largest in the bottom left corner. */
function halftoneOutline(time: number): Path2D {
  const ROWS = 15;
  const ROW_HEIGHT = 40;
  const COLUMNS = 17;
  const COLUMN_WIDTH = 46;
  // This far from the corner a dot is one pixel smaller. It grows, so the dots slowly spread.
  const falloff = 31 + time * 0.4;
  const dots = new Path2D();

  for (let row = 0; row < ROWS; row++)
    for (let column = 0; column < COLUMNS; column++) {
      const stagger = (row % 2) * (COLUMN_WIDTH / 2);
      const x = column * COLUMN_WIDTH + stagger;
      const y = height - row * ROW_HEIGHT;
      const fromCorner = Math.hypot(x, height - y);
      const radius = COLUMN_WIDTH / 2 - fromCorner / falloff;

      if (radius > 2) dots.addPath(new Path2D(oval(x, y, radius)));
    }

  return dots;
}
