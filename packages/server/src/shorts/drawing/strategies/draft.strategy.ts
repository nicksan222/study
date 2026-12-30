import { FRAME } from '../support/canvas.ts';
import type { Canvas2D } from '../support/canvas.ts';
import { cover, hatch, lightLine, stroke, wash } from '../support/ink.ts';
import type { Mark } from '../support/ink.ts';
import { settle } from '../support/motion.ts';
import { at, oval, trail } from '../support/outline.ts';
import { washedSleeve } from '../support/sleeve.ts';
import type { Limb } from '../support/sleeve.ts';
import type { Stage } from '../support/stage.ts';
import type { Ground } from '../support/style.ts';
import { within } from '../support/transition.ts';
import type { Change } from '../support/transition.ts';
import type { Technique, TitlePlace } from './technique.strategy.ts';

const { width, height } = FRAME;

/** How strongly a shape drawn in full is coloured, sleeves included. */
const FULL_WASH = 0.86;

/** From the edge of the sheet to the border drawn around the work. */
const MARGIN = 22;

/** Drafted in thin lines, as a technical drawing. */
export class DraftTechnique implements Technique {
  readonly coversWithFill = false;

  readonly lightLines = true;

  mark(canvas: Canvas2D, mark: Mark): void {
    if (mark.fill) {
      cover(canvas, mark);

      if (mark.full) wash(canvas, mark, mark.fill, FULL_WASH);
      // Added as light, since yellow laid over blue turns to mud.
      else wash(canvas, mark, mark.fill, 0.24, 'screen');

      // Cut parts are hatched in a technical drawing.
      if (!mark.solid && !mark.full) hatch(canvas, mark, mark.fill, 2);
    }

    stroke(canvas, new Path2D(mark.outline), lightLine(mark), mark.width ?? 5);
  }

  backdrop(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
    drawGrid(canvas);
    drawConstructionCircle(canvas, ground, index, time);
    drawBorder(canvas, ground);
    drawZoneMarks(canvas, ground);
  }

  /** A dimension line as long as the title, with a tick at both ends. */
  titleMark(stage: Stage, { left, width, under }: TitlePlace): void {
    const { accent } = stage.ground;
    const right = left + width * settle(stage.moment.time / 0.6);

    stage.line([at(left, under), at(right, under)], 1, accent, 4);

    for (const end of [left, right])
      stage.line([at(end, under - 10), at(end, under + 10)], 1, accent, 4);
  }

  sleeve(limb: Limb, cloth: string, stage: Stage): void {
    washedSleeve(limb, cloth, stage, FULL_WASH);
  }

  /** A scanning line leaves the next drawing behind it. */
  transition({ canvas, style, progress, leaving, arriving }: Change): void {
    const line = settle(progress) * height;

    leaving();
    within(canvas, [0, 0, width, line], arriving);
    canvas.fillStyle = style.caption.spoken;
    canvas.fillRect(0, line - 3, width, 6);
  }
}

/** Graph paper, with every fourth line heavier. */
function drawGrid(canvas: Canvas2D): void {
  const SQUARE = 30;

  for (let line = 0; line * SQUARE < height; line++) {
    const heavy = line % 4 === 0;
    const thickness = heavy ? 2 : 1;

    canvas.fillStyle = heavy ? '#ffffff24' : '#ffffff0f';
    canvas.fillRect(0, line * SQUARE, width, thickness);
    canvas.fillRect(line * SQUARE, 0, thickness, height);
  }
}

/** A large dashed circle behind the work, turning slowly. Every other sheet has it on the left. */
function drawConstructionCircle(
  canvas: Canvas2D,
  { ink }: Ground,
  index: number,
  time: number
): void {
  const middle = index % 2 ? at(120, 1010) : at(620, 940);

  canvas.strokeStyle = `${ink}2e`;
  canvas.lineWidth = 2;
  canvas.setLineDash([18, 10]);
  canvas.lineDashOffset = -time * 14;
  canvas.stroke(new Path2D(oval(middle.x, middle.y, 330)));
  canvas.setLineDash([]);
}

/** A thin border around the sheet, with heavier corners. */
function drawBorder(canvas: Canvas2D, { ink }: Ground): void {
  const [left, right] = [MARGIN, width - MARGIN];
  const [top, bottom] = [MARGIN, height - MARGIN];
  const LEG = 40;

  canvas.strokeStyle = `${ink}2e`;
  canvas.lineWidth = 2;
  canvas.strokeRect(left, top, right - left, bottom - top);

  canvas.strokeStyle = `${ink}8c`;
  canvas.lineWidth = 5;

  for (const corner of [
    [at(left, top + LEG), at(left, top), at(left + LEG, top)],
    [at(right - LEG, top), at(right, top), at(right, top + LEG)],
    [at(left, bottom - LEG), at(left, bottom), at(left + LEG, bottom)],
    [at(right - LEG, bottom), at(right, bottom), at(right, bottom - LEG)]
  ])
    canvas.stroke(new Path2D(trail(corner)));
}

/** Ticks outside the border that divide the sheet into zones, as on a map: 5 across and 8 down. */
function drawZoneMarks(canvas: Canvas2D, { ink }: Ground): void {
  const ACROSS = 5;
  const DOWN = 8;
  const TICK = 14;
  const outside = MARGIN - TICK;

  canvas.fillStyle = `${ink}59`;

  for (let zone = 1; zone < DOWN; zone++) {
    const y = (zone * height) / DOWN - 1;

    canvas.fillRect(outside, y, TICK, 2);
    canvas.fillRect(width - MARGIN, y, TICK, 2);
  }

  for (let zone = 1; zone < ACROSS; zone++)
    canvas.fillRect((zone * width) / ACROSS - 1, outside, 2, TICK);
}
