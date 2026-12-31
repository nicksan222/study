import { apart, FRAME, within } from '../support/canvas.ts';
import type { Canvas2D } from '../support/canvas.ts';
import { cover, lightLine, sketch, wash } from '../support/ink.ts';
import type { Mark } from '../support/ink.ts';
import { loop, settle, sway } from '../support/motion.ts';
import { at } from '../support/outline.ts';
import { scatter, specks } from '../support/scatter.ts';
import { washedSleeve } from '../support/sleeve.ts';
import type { Limb } from '../support/sleeve.ts';
import type { Stage } from '../support/stage.ts';
import type { Ground } from '../support/style.ts';
import type { Change } from '../support/transition.ts';
import type { Technique, TitlePlace } from './technique.strategy.ts';

const { width, height } = FRAME;

/** The pink of the chalkboard style and of a stick on its ledge. It is here because `style.ts` imports this file. */
export const PINK_CHALK = '#ff9db0';

/** How strongly a shape drawn in full is coloured, sleeves included. */
const FULL_WASH = 0.72;

/** Made on first use, since it is the same for every frame. */
let boardGrain: Path2D | undefined;

/** Chalked on a school board. */
export class ChalkTechnique implements Technique {
  readonly coversWithFill = false;

  readonly lightLines = true;

  mark(canvas: Canvas2D, mark: Mark): void {
    const colour = lightLine(mark);
    const { width: thickness = 6 } = mark;

    if (mark.fill) {
      cover(canvas, mark);
      wash(canvas, mark, mark.fill, mark.full ? FULL_WASH : 0.17);
    }

    // Chalk rubbed on with its side, faint enough to write over.
    if (mark.fill && !mark.solid) {
      const rubbed = { fill: mark.fill, fillStyle: 'hachure', hachureGap: 17, fillWeight: 5 };

      apart(canvas, () => {
        canvas.globalAlpha *= mark.full ? 0.5 : 0.2;
        sketch(canvas, mark, { roughness: 2.1, ...rubbed }, colour, thickness);
      });
    }

    sketch(canvas, mark, { roughness: 2.1, bowing: 1.4 }, colour, thickness);
  }

  backdrop(canvas: Canvas2D, _ground: Ground, index: number, time: number): void {
    drawWipedChalk(canvas, index);
    drawCrumbs(canvas);
    drawDust(canvas, time);
  }

  surround(canvas: Canvas2D, ground: Ground): void {
    const [, board] = ground.sky;

    // The board shows through chalk wherever it is rough.
    boardGrain ??= specks(5200, 2, 2);
    canvas.fillStyle = `${board}a6`;
    canvas.fill(boardGrain);
    drawBoardFrame(canvas);
    drawLedge(canvas, ground);
  }

  /** A wavy line. */
  titleMark(stage: Stage, { left, width, under }: TitlePlace): void {
    const WAVES = 8;
    const drawn = settle(stage.moment.time / 0.7);
    const wave = Array.from({ length: WAVES + 1 }, (_, step) =>
      at(left + (step / WAVES) * width, under + (step % 2 ? 5 : -3))
    );

    stage.line(wave, drawn, stage.ground.accent, 7);
  }

  sleeve(limb: Limb, cloth: string, stage: Stage): void {
    washedSleeve(limb, cloth, stage, FULL_WASH);
  }

  /** An eraser takes the board clean from left to right. */
  transition({ canvas, progress, leaving, arriving }: Change): void {
    const ERASER = 160;
    const front = settle(progress) * (width + ERASER);
    const back = front - ERASER;

    leaving();
    within(canvas, { left: 0, top: 0, width: back, height }, arriving);
    canvas.fillStyle = 'rgb(235 240 232 / 0.2)';
    canvas.fillRect(back, 0, ERASER, height);
  }
}

/** What is left of the lesson before this one, wiped off with the side of a hand. */
function drawWipedChalk(canvas: Canvas2D, index: number): void {
  canvas.lineCap = 'round';

  for (let swipe = 0; swipe < 9; swipe++) {
    const x = scatter(swipe + index * 9) * width;
    const y = scatter(swipe * 3 + index + 1) * height;
    const top = y - 90 + scatter(swipe) * 60;

    canvas.strokeStyle = swipe % 2 ? '#ffffff08' : '#ffffff05';
    canvas.lineWidth = 60 + scatter(swipe + 5) * 90;
    canvas.beginPath();
    canvas.moveTo(x - 260, y);
    canvas.quadraticCurveTo(x, top, x + 300, y + 30);
    canvas.stroke();
  }
}

/** Specks of chalk that stuck to the board. */
function drawCrumbs(canvas: Canvas2D): void {
  canvas.fillStyle = '#ffffff1c';

  for (let crumb = 0; crumb < 260; crumb++)
    canvas.fillRect(scatter(crumb) * width, scatter(crumb * 7 + 3) * height, 2, 2);
}

/** Chalk dust that sinks slowly through the light. */
function drawDust(canvas: Canvas2D, time: number): void {
  canvas.fillStyle = '#ffffff3d';

  for (let mote = 1; mote <= 16; mote++) {
    const fallen = loop(time, { every: 26 + mote, seed: mote });
    const drifting = sway(time, { every: 7, seed: mote }) * 24;
    const x = scatter(mote * 11) * width + drifting;
    const size = 3 + scatter(mote * 5) * 3;

    canvas.fillRect(x, fallen * height, size, size);
  }
}

/** The wood along the top and the sides, and the shadow it throws on the board. */
function drawBoardFrame(canvas: Canvas2D): void {
  const WOOD = 14;

  canvas.fillStyle = '#8a5b36';
  canvas.fillRect(0, 0, width, WOOD);
  canvas.fillRect(0, 0, WOOD, height);
  canvas.fillRect(width - WOOD, 0, WOOD, height);

  canvas.fillStyle = '#00000038';
  canvas.fillRect(WOOD, WOOD, width - 2 * WOOD, 6);
  canvas.fillRect(WOOD, WOOD, 5, height);
}

/** The ledge along the bottom, lit from above, with three pieces of chalk on it. */
function drawLedge(canvas: Canvas2D, ground: Ground): void {
  const top = height - 58;
  const front = height - 40;

  canvas.fillStyle = '#a26d43';
  canvas.fillRect(0, top, width, height - top);
  canvas.fillStyle = '#6d4526';
  canvas.fillRect(0, front, width, height - front);

  for (const { left, long, colour } of [
    { left: 88, long: 74, colour: ground.ink },
    { left: 186, long: 46, colour: PINK_CHALK },
    { left: 560, long: 62, colour: ground.accent }
  ]) {
    canvas.fillStyle = colour;
    canvas.beginPath();
    canvas.roundRect(left, top - 11, long, 14, 6);
    canvas.fill();
  }
}
