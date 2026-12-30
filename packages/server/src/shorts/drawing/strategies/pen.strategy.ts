import { apart, FRAME } from '../support/canvas.ts';
import type { Canvas2D } from '../support/canvas.ts';
import { hatch, sketch } from '../support/ink.ts';
import type { Mark } from '../support/ink.ts';
import { settle, sway } from '../support/motion.ts';
import { oval } from '../support/outline.ts';
import { outlinedSleeve } from '../support/sleeve.ts';
import type { Limb } from '../support/sleeve.ts';
import type { Stage } from '../support/stage.ts';
import type { Ground } from '../support/style.ts';
import { shifted } from '../support/transition.ts';
import type { Change } from '../support/transition.ts';
import type { Technique, TitlePlace } from './technique.strategy.ts';

const { width, height } = FRAME;

const LEAF = 'M0 0Q-60 -60 -150 -20Q-80 40 0 0Z';

/** Inked and coloured in by hand, in a notebook. */
export class PenTechnique implements Technique {
  readonly coversWithFill = true;

  readonly lightLines = false;

  mark(canvas: Canvas2D, mark: Mark): void {
    if (mark.fill) {
      const loose = !mark.solid && !mark.full;

      canvas.save();

      // The colour never quite meets the line, as when someone fills in their own drawing.
      if (loose) canvas.translate(7, 7);

      canvas.fillStyle = mark.fill;
      canvas.fill(new Path2D(mark.outline));

      if (loose) hatch(canvas, mark, mark.fill, 0.3, 16, 'multiply');

      canvas.restore();
    }

    sketch(canvas, mark, { roughness: 1.5, bowing: 1.2 }, mark.line ?? mark.ink, mark.width ?? 4.5);
  }

  backdrop(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
    canvas.fillStyle = '#d3e0f4';

    for (let y = 118; y < height; y += 58) canvas.fillRect(0, y, width, 2);

    canvas.fillStyle = `${ground.accent}59`;
    canvas.fillRect(24, 0, 3, height);
    drawShadow(canvas, ground, index, time);
  }

  surround(canvas: Canvas2D, ground: Ground): void {
    drawBinding(canvas, ground);
  }

  titleMark(stage: Stage, { left, width, under }: TitlePlace): void {
    const drawn = settle(stage.moment.time / 0.6);

    apart(stage.canvas, () => {
      stage.canvas.globalCompositeOperation = 'multiply';
      stage.canvas.fillStyle = stage.style.tints[0];
      stage.canvas.fillRect(left - 12, under - 44, (width + 24) * drawn, 36);
    });
  }

  sleeve(limb: Limb, cloth: string, { ground }: Stage): void {
    outlinedSleeve(limb, cloth, ground.ink);
  }

  /** The page is lifted and turned over the top. */
  transition({ canvas, progress, leaving, arriving }: Change): void {
    const lifted = settle(progress) * height;

    arriving();
    canvas.fillStyle = `rgb(30 40 70 / ${0.25 * (1 - progress)})`;
    canvas.fillRect(0, 0, width, height);
    shifted(canvas, 0, -lifted, leaving);
  }
}

/** The shadow of a twig by the window, moving in the wind. Every other page has it on the left. */
function drawShadow(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
  apart(canvas, () => {
    canvas.translate(index % 2 ? 0 : width, 620);
    canvas.scale(index % 2 ? -1 : 1, 1);
    canvas.rotate(0.05 * sway(time, 5.5, index));
    canvas.fillStyle = `${ground.ink}0d`;

    for (let leaf = 0; leaf < 6; leaf++) {
      apart(canvas, () => {
        canvas.translate(-20 - leaf * 26, -leaf * 74);
        canvas.rotate((leaf % 2 ? 0.5 : -0.9) + 0.09 * sway(time, 3.4, leaf));
        canvas.fill(new Path2D(LEAF));
      });
    }
  });
}

/** The wire that holds the notebook together. */
function drawBinding(canvas: Canvas2D, ground: Ground): void {
  for (let x = 30; x < width; x += 44) {
    canvas.fillStyle = `${ground.ink}4d`;
    canvas.fill(new Path2D(oval(x, 32, 9)));
    canvas.strokeStyle = '#6f7690';
    canvas.lineWidth = 5;
    canvas.lineCap = 'round';
    canvas.stroke(new Path2D(`M${x} 32C${x - 12} 22 ${x - 10} 4 ${x + 2} -8`));
  }
}
