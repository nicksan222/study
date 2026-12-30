import { apart, FRAME } from '../support/canvas.ts';
import type { Canvas2D } from '../support/canvas.ts';
import { stroke } from '../support/ink.ts';
import type { Mark } from '../support/ink.ts';
import { settle } from '../support/motion.ts';
import { oval, polygon } from '../support/outline.ts';
import { scatter, specks } from '../support/scatter.ts';
import { outlinedSleeve } from '../support/sleeve.ts';
import type { Limb } from '../support/sleeve.ts';
import type { Ground } from '../support/style.ts';
import { shifted, within } from '../support/transition.ts';
import type { Change } from '../support/transition.ts';
import type { Technique } from './technique.strategy.ts';

const { width, height } = FRAME;

let paperGrain: Path2D | undefined;

/** Cut from coloured paper, laid in layers. */
export class PaperTechnique implements Technique {
  readonly coversWithFill = true;

  readonly lightLines = false;

  mark(canvas: Canvas2D, mark: Mark): void {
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
  }

  backdrop(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
    const [far, middle, near] = ground.land!;

    drawSky(canvas, ground, index, time);
    // Nearer layers drift further, which gives the paper its depth.
    drawRidge(canvas, far, { base: 1108, swell: 36, phase: index * 1.7 + time * 0.02 });
    drawRidge(canvas, middle, { base: 1150, swell: 26, phase: index * 2.9 + 2 + time * 0.04 });

    if (!ground.night) drawTrees(canvas, near, index);

    drawRidge(canvas, near, { base: 1196, swell: 18, phase: index * 0.8 + 4 + time * 0.06 });
  }

  surround(canvas: Canvas2D): void {
    paperGrain ??= specks(1500, 3, 1.4);
    canvas.fillStyle = '#5a3a1e1a';
    canvas.fill(paperGrain);
  }

  sleeve(limb: Limb, cloth: string): void {
    outlinedSleeve(limb, cloth, '#0b133026');
  }

  /** The next page pushes the last one off the table. */
  transition({ canvas, progress, leaving, arriving }: Change): void {
    const moved = settle(progress);

    shifted(canvas, -moved * width * 0.4, 0, leaving);
    canvas.fillStyle = `rgb(10 14 30 / ${0.35 * moved})`;
    canvas.fillRect(0, 0, width, height);
    within(canvas, [width * (1 - moved), 0, width, height], () =>
      shifted(canvas, width * (1 - moved), 0, arriving)
    );
  }
}

function drawSky(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
  const x = [560, 170, 540][index % 3]!;

  if (ground.night) {
    canvas.fillStyle = `${ground.ink}cc`;

    for (let star = 0; star < 46; star++) {
      const twinkle = 1.5 + scatter(star) * 2.5 + Math.sin(time * 2 + star) * 0.8;

      canvas.fill(
        new Path2D(oval(scatter(star * 3 + 1) * width, scatter(star * 5 + 2) * 860, twinkle))
      );
    }
  }

  canvas.fillStyle = `${ground.night ? ground.ink : '#ffffff'}2e`;

  for (const radius of [330, 240, 150]) canvas.fill(new Path2D(oval(x, 800 - time * 3, radius)));
}

function drawRidge(
  canvas: Canvas2D,
  colour: string,
  { base, swell, phase }: { base: number; swell: number; phase: number }
): void {
  const ridge = (lift: number) => {
    canvas.beginPath();
    canvas.moveTo(0, height);

    for (let x = 0; x <= width; x += 20)
      canvas.lineTo(
        x,
        base -
          lift +
          Math.sin(x / 150 + phase) * swell +
          Math.sin(x / 61 + phase * 2) * swell * 0.25
      );

    canvas.lineTo(width, height);
    canvas.fill();
  };

  canvas.fillStyle = '#0b13302b';
  ridge(12);
  canvas.fillStyle = colour;
  ridge(0);
}

function drawTrees(canvas: Canvas2D, colour: string, index: number): void {
  canvas.fillStyle = colour;

  for (let tree = 0; tree < 7; tree++) {
    const x =
      tree < 4 ? scatter(tree + index) * 170 - 10 : width - scatter(tree + index) * 170 + 10;
    const tall = 60 + scatter(tree * 7 + index) * 68;

    for (const tier of [0, 0.28, 0.56]) {
      const top = 1192 - tall + tall * tier;
      const half = tall * (0.16 + tier * 0.24);

      canvas.fill(
        new Path2D(
          polygon([
            { x, y: top },
            { x: x + half, y: top + tall * 0.42 },
            { x: x - half, y: top + tall * 0.42 }
          ])
        )
      );
    }
  }
}
