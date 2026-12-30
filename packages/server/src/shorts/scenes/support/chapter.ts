import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import { columns, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { settle } from '../../drawing/support/motion.ts';
import { burst, rectangle } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { AREA } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene } from './define-scene.ts';

/** More steps than this in a row are too small to count, so they stand for several parts each. */
const MOST_STEPS = 12;

/** Marks the step this part is with a dot that keeps running through it. */
function runThrough(stage: Stage, step: Box): void {
  const reach = (step.width - step.height) / 2;

  stage.travel(
    [
      { x: step.x - reach, y: step.y },
      { x: step.x + reach, y: step.y }
    ],
    stage.awake,
    { colour: stage.on(stage.ground.accent), radius: 9 }
  );
}

/** How far into the series this part is, as a row of steps. */
function drawProgress(stage: Stage, box: Box, share: number, count: number): void {
  const places = columns(box, count, { gap: 10 });
  const at = Math.max(1, Math.round(share * count)) - 1;

  for (const [index, place] of places.entries()) {
    const reached = index <= at;

    stage.shape(rectangle(place, place.height / 2), {
      line: stage.ground.ink,
      width: 5,
      solid: true,
      ...(reached && { fill: stage.ground.accent, full: true })
    });
  }

  runThrough(stage, places[at]!);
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
    const [name, steps] = split(rest, 0.86, { gap: 24 });
    const arrived = settle(stage.moment.time / 0.5);
    const fill = stage.tint(part);

    apart(stage.canvas, () => {
      stage.zoom(number, 0.7 + 0.3 * arrived, (1 - arrived) * -8);
      apart(stage.canvas, () => {
        stage.zoom(number, 1, stage.moment.time * 4);
        stage.shape(burst(number, 236, 212, 22), { fill, solid: true });
      });
      stage.words(
        `${part}/${parts}`,
        { ...number, width: 350, height: 240 },
        {
          size: 200,
          align: 'center',
          on: fill,
          family: stage.style.display.family
        }
      );
    });
    stage.display(series, name, { align: 'center' });
    drawProgress(stage, { ...steps, height: 34 }, part / parts, Math.min(parts, MOST_STEPS));
  }
});
