import { FRAME } from '../support/canvas.ts';
import type { Canvas2D } from '../support/canvas.ts';
import { stroke } from '../support/ink.ts';
import type { Mark } from '../support/ink.ts';
import { oval, polygon } from '../support/outline.ts';
import { outlinedSleeve } from '../support/sleeve.ts';
import type { Limb } from '../support/sleeve.ts';
import type { Stage } from '../support/stage.ts';
import type { Ground } from '../support/style.ts';
import type { Change } from '../support/transition.ts';
import type { Technique } from './technique.strategy.ts';

const { width, height } = FRAME;

/** Printed in flat blocks of colour. */
export class FlatTechnique implements Technique {
  readonly coversWithFill = true;

  readonly lightLines = false;

  mark(canvas: Canvas2D, mark: Mark): void {
    const path = new Path2D(mark.outline);

    if (mark.fill) {
      canvas.fillStyle = mark.fill;
      canvas.fill(path);
    }

    if (mark.line) stroke(canvas, path, mark.line, mark.width ?? 10);
  }

  backdrop(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
    // One large shape that leaves the frame, in a slightly different tone of the background.
    canvas.fillStyle = `${ground.ink}14`;
    canvas.save();

    if (index % 3 === 0) canvas.fill(new Path2D(oval(650, 1090, 430 + time * 5)));
    else if (index % 3 === 1)
      canvas.fill(
        new Path2D(
          polygon([
            { x: 0, y: 760 - time * 5 },
            { x: width, y: 1080 },
            { x: width, y: height },
            { x: 0, y: height }
          ])
        )
      );
    else drawHalftone(canvas, time);

    canvas.restore();
  }

  sleeve(limb: Limb, cloth: string, stage: Stage): void {
    outlinedSleeve(limb, cloth, `${stage.style.on[0]}40`);
  }

  /** Two blocks of colour cross the frame, and the scene changes behind them. */
  transition({ canvas, style, progress, leaving, arriving }: Change): void {
    const top = (delay: number) => height * (1 - 2 * Math.max(0, progress * 1.25 - delay));

    if (progress < 0.5) leaving();
    else arriving();

    canvas.fillStyle = style.tints[1];
    canvas.fillRect(0, top(0), width, height);
    canvas.fillStyle = style.tints[0];
    canvas.fillRect(0, top(0.12), width, height * 0.9);
  }
}

/** Printed dots that grow towards the corner. */
function drawHalftone(canvas: Canvas2D, time: number): void {
  const dots = new Path2D();

  for (let row = 0; row < 15; row++)
    for (let column = 0; column < 17; column++) {
      const [x, y] = [column * 46 + (row % 2) * 23, height - row * 40];
      const radius = 23 - Math.hypot(x, height - y) / (31 + time * 0.4);

      if (radius > 2) dots.addPath(new Path2D(oval(x, y, radius)));
    }

  canvas.fill(dots);
}
