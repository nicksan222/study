import { FRAME } from '../support/canvas.ts';
import type { Canvas2D } from '../support/canvas.ts';
import { cover, hatch, lightLine, stroke, wash } from '../support/ink.ts';
import type { Mark } from '../support/ink.ts';
import { settle } from '../support/motion.ts';
import { oval } from '../support/outline.ts';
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
      if (!mark.solid && !mark.full) hatch(canvas, mark, mark.fill, 0.3, 2);
    }

    stroke(canvas, new Path2D(mark.outline), lightLine(mark), mark.width ?? 5);
  }

  backdrop(canvas: Canvas2D, ground: Ground, index: number, time: number): void {
    for (let line = 0; line * 30 < height; line++) {
      canvas.fillStyle = line % 4 ? '#ffffff0f' : '#ffffff24';
      canvas.fillRect(0, line * 30, width, line % 4 ? 1 : 2);
      canvas.fillRect(line * 30, 0, line % 4 ? 1 : 2, height);
    }

    // Construction lines around the work.
    canvas.strokeStyle = `${ground.ink}2e`;
    canvas.lineWidth = 2;
    canvas.setLineDash([18, 10]);
    canvas.lineDashOffset = -time * 14;
    canvas.stroke(new Path2D(oval(index % 2 ? 120 : 620, index % 2 ? 1010 : 940, 330)));
    canvas.setLineDash([]);
    canvas.strokeRect(22, 22, width - 44, height - 44);

    // The zones of the sheet, marked along its border.
    for (let zone = 1; zone < 8; zone++) {
      canvas.fillStyle = `${ground.ink}59`;
      canvas.fillRect(8, zone * 160 - 1, 14, 2);
      canvas.fillRect(width - 22, zone * 160 - 1, 14, 2);

      if (zone < 5) canvas.fillRect(zone * 144 - 1, 8, 2, 14);
    }

    canvas.lineWidth = 5;
    canvas.strokeStyle = `${ground.ink}8c`;
    canvas.stroke(
      new Path2D(
        `M22 62V22H62M${width - 62} 22H${width - 22}V62M22 ${height - 62}V${height - 22}H62M${width - 62} ${height - 22}H${width - 22}V${height - 62}`
      )
    );
  }

  titleMark(stage: Stage, { left, width, under }: TitlePlace): void {
    const drawn = settle(stage.moment.time / 0.6);
    const right = left + width * drawn;

    stage.line(
      [
        { x: left, y: under },
        { x: right, y: under }
      ],
      1,
      stage.ground.accent,
      4
    );

    for (const x of [left, right])
      stage.line(
        [
          { x, y: under - 10 },
          { x, y: under + 10 }
        ],
        1,
        stage.ground.accent,
        4
      );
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
