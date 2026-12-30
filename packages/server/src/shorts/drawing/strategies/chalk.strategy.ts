import { apart, FRAME } from '../support/canvas.ts';
import type { Canvas2D } from '../support/canvas.ts';
import { cover, lightLine, sketch, wash } from '../support/ink.ts';
import type { Mark } from '../support/ink.ts';
import { loop, settle, sway } from '../support/motion.ts';
import { scatter, specks } from '../support/scatter.ts';
import { washedSleeve } from '../support/sleeve.ts';
import type { Limb } from '../support/sleeve.ts';
import type { Stage } from '../support/stage.ts';
import type { Ground } from '../support/style.ts';
import { within } from '../support/transition.ts';
import type { Change } from '../support/transition.ts';
import type { Technique, TitlePlace } from './technique.strategy.ts';

const { width, height } = FRAME;

/** How strongly a shape drawn in full is coloured, sleeves included. */
const FULL_WASH = 0.72;

let boardGrain: Path2D | undefined;

/** Chalked on a school board. */
export class ChalkTechnique implements Technique {
  readonly coversWithFill = false;

  readonly lightLines = true;

  mark(canvas: Canvas2D, mark: Mark): void {
    const colour = lightLine(mark);
    const width = mark.width ?? 6;

    if (mark.fill) {
      cover(canvas, mark);
      wash(canvas, mark, mark.fill, mark.full ? FULL_WASH : 0.17);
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
  }

  backdrop(canvas: Canvas2D, _ground: Ground, index: number, time: number): void {
    // What is left of the lesson before this one, wiped off with the side of a hand.
    canvas.lineCap = 'round';

    for (let swipe = 0; swipe < 9; swipe++) {
      const [x, y] = [scatter(swipe + index * 9) * width, scatter(swipe * 3 + index + 1) * height];

      canvas.strokeStyle = swipe % 2 ? '#ffffff08' : '#ffffff05';
      canvas.lineWidth = 60 + scatter(swipe + 5) * 90;
      canvas.beginPath();
      canvas.moveTo(x - 260, y);
      canvas.quadraticCurveTo(x, y - 90 + scatter(swipe) * 60, x + 300, y + 30);
      canvas.stroke();
    }

    canvas.fillStyle = '#ffffff1c';

    for (let grain = 0; grain < 260; grain++)
      canvas.fillRect(scatter(grain) * width, scatter(grain * 7 + 3) * height, 2, 2);

    drawDust(canvas, time);
  }

  surround(canvas: Canvas2D, ground: Ground): void {
    // The board shows through chalk wherever it is rough.
    boardGrain ??= specks(5200, 2, 2);
    canvas.fillStyle = `${ground.sky[1]}a6`;
    canvas.fill(boardGrain);
    drawBoardFrame(canvas);
  }

  titleMark(stage: Stage, { left, width, under }: TitlePlace): void {
    const drawn = settle(stage.moment.time / 0.7);
    const wave = Array.from({ length: 9 }, (_, step) => ({
      x: left + (step / 8) * width,
      y: under + (step % 2 ? 5 : -3)
    }));

    stage.line(wave, drawn, stage.ground.accent, 7);
  }

  sleeve(limb: Limb, cloth: string, stage: Stage): void {
    washedSleeve(limb, cloth, stage, FULL_WASH);
  }

  /** An eraser takes the board clean from left to right. */
  transition({ canvas, progress, leaving, arriving }: Change): void {
    const edge = settle(progress) * (width + 160);

    leaving();
    within(canvas, [0, 0, edge - 160, height], arriving);
    canvas.fillStyle = 'rgb(235 240 232 / 0.2)';
    canvas.fillRect(edge - 160, 0, 160, height);
  }
}

/** Chalk dust that sinks slowly through the light. */
function drawDust(canvas: Canvas2D, time: number): void {
  canvas.fillStyle = '#ffffff3d';

  for (let mote = 1; mote <= 16; mote++) {
    const fallen = loop(time, { every: 26 + mote, seed: mote });
    const x = scatter(mote * 11) * width + sway(time, { every: 7, seed: mote }) * 24;
    const size = 3 + scatter(mote * 5) * 3;

    canvas.fillRect(x, fallen * height, size, size);
  }
}

/** The wood around the board, and the ledge below with the chalk and what it left behind. */
function drawBoardFrame(canvas: Canvas2D): void {
  canvas.fillStyle = '#8a5b36';
  canvas.fillRect(0, 0, width, 14);
  canvas.fillRect(0, 0, 14, height);
  canvas.fillRect(width - 14, 0, 14, height);
  canvas.fillStyle = '#00000038';
  canvas.fillRect(14, 14, width - 28, 6);
  canvas.fillRect(14, 14, 5, height);
  canvas.fillStyle = '#a26d43';
  canvas.fillRect(0, 1222, width, 58);
  canvas.fillStyle = '#6d4526';
  canvas.fillRect(0, 1240, width, 40);

  for (const [x, long, colour] of [
    [88, 74, '#f6f3e6'],
    [186, 46, '#ff9db0'],
    [560, 62, '#ffe07a']
  ] as const) {
    canvas.fillStyle = colour;
    canvas.beginPath();
    canvas.roundRect(x, 1211, long, 14, 6);
    canvas.fill();
  }
}
