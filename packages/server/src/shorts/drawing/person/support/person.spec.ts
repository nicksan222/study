import { expect, it } from 'vite-plus/test';

import { openCanvas } from '../../../rendering/support/bun/canvas.ts';
import { Stage } from '../../support/stage.ts';
import { styles } from '../../support/style.ts';
import { drawPerson } from './person.ts';

type Options = Parameters<typeof drawPerson>[3];

const thinker: Options = { who: 1, mood: 'puzzled', right: 'chin', look: -0.5 };

const people: [string, Options][] = [
  ['thinking', thinker],
  ['explaining', { who: 0, right: 'raise', talking: 1 }],
  ['showing', { who: 4, right: 'open', talking: 1 }],
  ['amazed', { who: 3, mood: 'surprised', left: 'holdHead', right: 'holdHead' }],
  ['listening', { who: 2, mood: 'proud' }]
];

function drawn(time: number, options: Options) {
  const { context } = openCanvas();
  const moment = { time, duration: 6, cues: [], index: 0, first: 0, total: 1 };
  const stage = new Stage(context, styles.bold, moment, 'english', []);

  drawPerson(stage, 360, 700, options);

  return { head: stage.placed[0]!.box, pixels: context.getImageData(110, 340, 500, 600).data };
}

/** How many of the pixels are clearly another colour. */
function changed(one: Uint8ClampedArray, other: Uint8ClampedArray): number {
  return one.filter((value, index) => Math.abs(value - other[index]!) > 60).length;
}

it.for(people)('keeps someone moving after they have arrived: %s', ([, options]) => {
  const moments = [2, 2.7, 3.4, 4.1].map((time) => drawn(time, options).pixels);

  for (const [index, pixels] of moments.slice(1).entries())
    expect(changed(moments[index]!, pixels)).toBeGreaterThan(1500);

  expect(Bun.hash(drawn(2.7, options).pixels)).toBe(Bun.hash(moments[1]!));
});

it.for(people)('keeps the head near its place and never lets it jump: %s', ([, options]) => {
  const heads = Array.from({ length: 90 }, (_, frame) => drawn(1 + frame / 30, options).head);

  for (const [index, head] of heads.entries()) {
    const before = heads[Math.max(0, index - 1)]!;

    expect(Math.hypot(head.x - 360, head.y - heads[0]!.y)).toBeLessThan(20);
    expect(Math.hypot(head.x - before.x, head.y - before.y)).toBeLessThan(2);
  }
});
