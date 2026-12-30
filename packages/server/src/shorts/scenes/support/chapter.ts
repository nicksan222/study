import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import { columns, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { settle } from '../../drawing/support/motion.ts';
import { at, burst, rectangle } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { AREA } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene } from './define-scene.ts';

/** More steps than this in a row are too small to count, so they stand for several parts each. */
const MOST_STEPS = 12;

/** The number of the part on a burst that turns slowly. It swings into place and grows. */
function drawNumber(stage: Stage, box: Box, label: string, fill: string): void {
  const { time } = stage.moment;
  const arrived = settle(time / 0.5);
  const insideBurst = { ...box, width: 350, height: 240 };

  apart(stage.canvas, () => {
    stage.zoom(box, 0.7 + 0.3 * arrived, (1 - arrived) * -8);
    apart(stage.canvas, () => {
      stage.zoom(box, 1, time * 4);
      stage.shape(burst(box, 236, 212, 22), { fill, solid: true });
    });
    stage.words(label, insideBurst, {
      size: 200,
      align: 'center',
      on: fill,
      family: stage.style.display.family
    });
  });
}

/** How far into the series this part is, as a row of steps filled up to the current one. */
function drawProgress(stage: Stage, box: Box, share: number, count: number): void {
  const steps = columns(box, count, { gap: 10 });
  // The first part of a long series would round down to no step at all.
  const current = Math.max(1, Math.round(share * count)) - 1;

  for (const [index, step] of steps.entries()) {
    const reached = index <= current;

    stage.shape(rectangle(step, step.height / 2), {
      line: stage.ground.ink,
      width: 5,
      solid: true,
      ...(reached && { fill: stage.ground.accent, full: true })
    });
  }

  runThrough(stage, steps[current]!);
}

/** Marks the step this part is with a dot that keeps running through it. */
function runThrough(stage: Stage, step: Box): void {
  const reach = (step.width - step.height) / 2;

  stage.travel([at(step.x - reach, step.y), at(step.x + reach, step.y)], stage.awake, {
    colour: stage.on(stage.ground.accent),
    radius: 9
  });
}

/**
 * Opens every part of a series after the first, so someone who scrolls into the middle knows what
 * it continues. Study adds it when it splits long material; writers never choose it.
 */
export const chapter = defineScene({
  use: 'to open a later part of a series.',
  fields: {
    series: shown(80, 'What the series is about.'),
    part: z.number().int().min(1),
    parts: z.number().int().min(1)
  },
  draw(stage: Stage, { series, part, parts }) {
    const [number, rest] = split(AREA, 0.5, { gap: 24 });
    const [name, progress] = split(rest, 0.86, { gap: 24 });
    const steps = { ...progress, height: 34 };

    drawNumber(stage, number, `${part}/${parts}`, stage.tint(part));
    stage.display(series, name, { align: 'center' });
    drawProgress(stage, steps, part / parts, Math.min(parts, MOST_STEPS));
  }
});
