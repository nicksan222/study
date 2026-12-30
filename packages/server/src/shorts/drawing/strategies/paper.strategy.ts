import { apart, FRAME } from '../support/canvas.ts';
import type { Canvas2D } from '../support/canvas.ts';
import { stroke } from '../support/ink.ts';
import type { Mark } from '../support/ink.ts';
import { settle } from '../support/motion.ts';
import { at, oval, polygon } from '../support/outline.ts';
import type { Point } from '../support/outline.ts';
import { scatter, specks } from '../support/scatter.ts';
import { outlinedSleeve } from '../support/sleeve.ts';
import type { Limb } from '../support/sleeve.ts';
import type { Ground } from '../support/style.ts';
import { shifted, within } from '../support/transition.ts';
import type { Change } from '../support/transition.ts';
import type { Technique } from './technique.strategy.ts';

const { width, height } = FRAME;

/** The colour of every shadow, to be followed by how strong it is. */
const SHADOW = '#0b1330';

/** Made on first use, since it is the same for every frame. */
let paperGrain: Path2D | undefined;

/** Cut from coloured paper, laid in layers. */
export class PaperTechnique implements Technique {
  readonly coversWithFill = true;

  readonly lightLines = false;

  mark(canvas: Canvas2D, { outline, fill, line, width: thickness = 7 }: Mark): void {
    const path = new Path2D(outline);

    if (fill) {
      dropShadow(canvas, path, 12, `${SHADOW}1f`);
      dropShadow(canvas, path, 5, `${SHADOW}2e`);
      canvas.fillStyle = fill;
      canvas.fill(path);
      lightUpperEdge(canvas, path);
    }

    if (line) stroke(canvas, path, line, thickness);
  }

  /** Hills under the sky. The nearer ones drift faster, which gives the paper its depth. */
  backdrop(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
    const [far, middle, near] = ground.land!;

    if (ground.night) drawStars(canvas, ground, time);

    drawSun(canvas, ground, index, time);
    drawHills(canvas, far, { level: 1108, swell: 36, phase: index * 1.7 + time * 0.02 });
    drawHills(canvas, middle, { level: 1150, swell: 26, phase: index * 2.9 + 2 + time * 0.04 });

    if (!ground.night) drawTrees(canvas, near, index);

    drawHills(canvas, near, { level: 1196, swell: 18, phase: index * 0.8 + 4 + time * 0.06 });
  }

  surround(canvas: Canvas2D): void {
    paperGrain ??= specks(1500, 3, 1.4);
    canvas.fillStyle = '#5a3a1e1a';
    canvas.fill(paperGrain);
  }

  sleeve(limb: Limb, cloth: string): void {
    outlinedSleeve(limb, cloth, `${SHADOW}26`);
  }

  /** The next page pushes the last one off the table. */
  transition({ canvas, progress, leaving, arriving }: Change): void {
    const moved = settle(progress);
    const edgeOfNext = width * (1 - moved);

    shifted(canvas, -moved * width * 0.4, 0, leaving);
    canvas.fillStyle = `rgb(10 14 30 / ${0.35 * moved})`;
    canvas.fillRect(0, 0, width, height);
    within(canvas, [edgeOfNext, 0, width, height], () => shifted(canvas, edgeOfNext, 0, arriving));
  }
}

function dropShadow(canvas: Canvas2D, path: Path2D, drop: number, colour: string): void {
  apart(canvas, () => {
    canvas.translate(0, drop);
    canvas.fillStyle = colour;
    canvas.fill(path);
  });
}

/** Light catches the upper edge of the paper. */
function lightUpperEdge(canvas: Canvas2D, path: Path2D): void {
  apart(canvas, () => {
    canvas.clip(path);
    canvas.translate(0, 2);
    stroke(canvas, path, '#ffffff52', 4);
  });
}

function drawStars(canvas: Canvas2D, { ink }: Ground, time: number): void {
  const LOWEST = 860;

  canvas.fillStyle = `${ink}cc`;

  for (let star = 0; star < 46; star++) {
    const x = scatter(star * 3 + 1) * width;
    const y = scatter(star * 5 + 2) * LOWEST;
    const twinkling = Math.sin(time * 2 + star) * 0.8;
    const radius = 1.5 + scatter(star) * 2.5 + twinkling;

    canvas.fill(new Path2D(oval(x, y, radius)));
  }
}

/** The sun, or the moon at night, as three discs of light that rise slowly. */
function drawSun(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
  const places = [560, 170, 540];
  const x = places[index % places.length]!;
  const y = 800 - time * 3;

  canvas.fillStyle = `${ground.night ? ground.ink : '#ffffff'}2e`;

  for (const radius of [330, 240, 150]) canvas.fill(new Path2D(oval(x, y, radius)));
}

interface Hills {
  /** The height they rise and fall around. */
  readonly level: number;
  readonly swell: number;
  /** Which part of the endless row of hills is in view. */
  readonly phase: number;
}

function drawHills(canvas: Canvas2D, colour: string, hills: Hills): void {
  canvas.fillStyle = `${SHADOW}2b`;
  canvas.fill(new Path2D(hillsOutline(hills, 12)));
  canvas.fillStyle = colour;
  canvas.fill(new Path2D(hillsOutline(hills)));
}

function hillsOutline({ level, swell, phase }: Hills, raised = 0): string {
  const ridge: Point[] = [];

  for (let x = 0; x <= width; x += 20) {
    const broadWave = Math.sin(x / 150 + phase) * swell;
    const smallWave = Math.sin(x / 61 + phase * 2) * swell * 0.25;

    ridge.push(at(x, level - raised + broadWave + smallWave));
  }

  return polygon([at(0, height), ...ridge, at(width, height)]);
}

/** Four trees near the left side and three near the right, which leaves the middle free. */
function drawTrees(canvas: Canvas2D, colour: string, index: number): void {
  canvas.fillStyle = colour;

  for (let tree = 0; tree < 7; tree++) {
    const fromSide = scatter(tree + index) * 170;
    const x = tree < 4 ? fromSide - 10 : width - fromSide + 10;

    drawTree(canvas, x, 60 + scatter(tree * 7 + index) * 68);
  }
}

/** A fir of three tiers that widen towards its foot, which stands behind the nearest hills. */
function drawTree(canvas: Canvas2D, x: number, tall: number): void {
  const FOOT = 1192;

  for (const down of [0, 0.28, 0.56]) {
    const tip = FOOT - tall + tall * down;
    const hem = tip + tall * 0.42;
    const reach = tall * (0.16 + down * 0.24);

    canvas.fill(new Path2D(polygon([at(x, tip), at(x + reach, hem), at(x - reach, hem)])));
  }
}
