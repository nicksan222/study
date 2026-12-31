import { expect, it } from 'vite-plus/test';

import { eyelid, loop, pulse, spell, sway, visit } from './motion.ts';

const FRAME = 1 / 30;

const frames = Array.from({ length: 30 * 30 }, (_, frame) => frame * FRAME);

/** The range of a movement over half a minute, and the most it moves from one frame to the next. */
function travelled(at: (time: number) => number) {
  const values = frames.map(at);

  return {
    lowest: Math.min(...values),
    highest: Math.max(...values),
    fastest: Math.max(...values.slice(1).map((value, index) => Math.abs(value - values[index]!)))
  };
}

it.for([
  ['sway', (time: number) => sway(time, { every: 3, seed: 2 }), -1],
  ['pulse', (time: number) => pulse(time, { every: 1.5, seed: 2 }), 0],
  ['spell', (time: number) => spell(time, { every: 3, share: 0.4, seed: 2 }), 0],
  ['visit', (time: number) => visit(time, [0, 1, 0.3], { every: 1.4 }), 0]
] as const)('moves between its limits without a jump: %s', ([, movement, least]) => {
  const { lowest, highest, fastest } = travelled(movement);

  expect(lowest).toBeGreaterThanOrEqual(least);
  expect(lowest).toBeLessThan(least + 0.2);
  expect(highest).toBeLessThanOrEqual(1);
  expect(highest).toBeGreaterThan(0.8);
  expect(fastest).toBeLessThan(0.25);
});

it('starts a loop somewhere else for another seed', () => {
  expect(loop(3.5, { every: 2 })).toBeCloseTo(0.75);
  expect(loop(3.5, { every: 2, seed: 1 })).not.toBeCloseTo(loop(3.5, { every: 2, seed: 2 }));
});

it('blinks now and then, and not at a steady beat', () => {
  const blinks = frames.filter((time) => eyelid(time, 1) < 0.3 && eyelid(time - FRAME, 1) >= 0.3);
  const pauses = blinks.slice(1).map((time, index) => time - blinks[index]!);

  expect(blinks.length).toBeGreaterThanOrEqual(8);
  expect(blinks.length).toBeLessThanOrEqual(13);
  expect(Math.max(...pauses) - Math.min(...pauses)).toBeGreaterThan(0.5);
});
