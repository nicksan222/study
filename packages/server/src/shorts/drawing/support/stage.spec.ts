import { expect, it } from 'vite-plus/test';

import { openCanvas } from '../../rendering/support/bun/canvas.ts';
import { FRAME } from './canvas.ts';
import { Stage } from './stage.ts';
import { styles } from './style.ts';

/** The lowest row of the canvas that anything was drawn in. */
function lowestInk(pixels: Uint8ClampedArray): number {
  const last = pixels.findLastIndex((value, index) => index % 4 === 3 && value > 128);

  return Math.floor(last / 4 / FRAME.width);
}

it('draws the line under a title clear of letters that fill their whole line', () => {
  const { context } = openCanvas();
  // At its first moment the line is yet to be drawn, so the letters are all there is.
  const moment = { time: 0, duration: 4, cues: [], index: 0, first: 0, total: 1 };
  const stage = new Stage(context, styles.chalkboard, moment, 'english', []);

  const room = stage.title(
    '植物は太陽の光を使って水と二酸化炭素から糖と酸素を作り出します植物は太陽',
    250
  );
  const line = room.y - room.height / 2 - 34;
  const { data } = context.getImageData(0, 0, FRAME.width, FRAME.height);

  expect(line - lowestInk(data)).toBeGreaterThanOrEqual(26);
});
