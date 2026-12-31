import { expect, it } from 'vite-plus/test';

import { openCanvas } from '../../rendering/support/bun/canvas.ts';
import { FRAME } from './canvas.ts';
import { habits } from './habits.ts';
import type { HabitName } from './habits.ts';
import { Stage } from './stage.ts';
import { styles } from './style.ts';

/** The lowest row of the canvas that anything was drawn in. */
function lowestInk(pixels: Uint8ClampedArray): number {
  const last = pixels.findLastIndex((value, index) => index % 4 === 3 && value > 128);

  return Math.floor(last / 4 / FRAME.width);
}

const stageAt = (time: number) => {
  const { context } = openCanvas();
  const moment = { time, duration: 8, cues: [1, 4], index: 0, first: 0, total: 1 };

  return { context, stage: new Stage(context, styles.bold, moment, 'english', []) };
};

const moments = Array.from({ length: 60 }, (_, step) => step / 10);

it.for(Object.keys(habits) as HabitName[])('keeps what moves near its place: %s', (habit) => {
  const box = { x: 360, y: 500, width: 200, height: 200 };
  const places = moments.map((time) => {
    const { stage } = stageAt(time);

    stage.idle(habit, box, () => stage.place({ kind: 'symbol', box }));

    return stage.placed[0]!.box;
  });

  // Nothing moves yet while it arrives.
  expect(places[0]).toMatchObject(box);

  for (const { x, y, width } of places) {
    expect(Math.hypot(x - box.x, y - box.y)).toBeLessThan(12);
    expect(width).toBeLessThan(box.width * 1.13);
  }
});

it('lets words on a badge move by no more than a pixel or two', () => {
  const middles = moments.map((time) => {
    const { stage } = stageAt(time);

    stage.badge('12', { x: 200, y: 300 }, '#ffffff', 92);

    return stage.placed.find(({ kind }) => kind === 'words')!.box;
  });

  for (const middle of [middles.map(({ x }) => x), middles.map(({ y }) => y)])
    expect(Math.max(...middle) - Math.min(...middle)).toBeLessThan(2);
});

it('counts idle movement from when the narrator reaches a part', () => {
  const awake = (time: number, part: number) => {
    const { stage } = stageAt(time);
    let seen = 0;

    stage.reveal(part, 2, { x: 0, y: 0, width: 10, height: 10 }, () => {
      seen = stage.awake;
    });

    return seen;
  };

  expect([awake(4.2, 0), awake(4.2, 1), awake(6, 1)]).toEqual([1, 0, 1]);
});

it('emphasises only the part being talked about', () => {
  const strongest = (part: number, from: number) =>
    Math.max(...moments.slice(0, 20).map((time) => stageAt(from + time).stage.emphasis(part, 2)));

  expect(strongest(0, 1)).toBeGreaterThan(0.8);
  expect(strongest(0, 4.4)).toBe(0);
  expect(strongest(1, 1)).toBe(0);
});

it('sends a dot along a line once the line is there', () => {
  const inked = (progress: number) => {
    const { stage, context } = stageAt(3);

    stage.travel(
      [
        { x: 100, y: 200 },
        { x: 500, y: 200 }
      ],
      progress,
      { colour: '#ff0000', seconds: 2 }
    );

    return context.getImageData(300, 200, 1, 1).data[3];
  };

  // Halfway through its second trip after three seconds.
  expect([inked(0.5), inked(1)]).toEqual([0, 255]);
});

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
