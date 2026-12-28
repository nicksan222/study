import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import { settle } from '../../drawing/support/motion.ts';
import { oval, split } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { AREA } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene } from './define-scene.ts';

/** More dots than this in a row are too small to count. */
const MOST_DOTS = 12;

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
    const [number, rest] = split(AREA, 0.48, 20);
    const [name, dots] = split(rest, 0.72, 20);
    const arrived = settle(stage.moment.time / 0.5);
    const fill = stage.tint(part);

    apart(stage.canvas, () => {
      stage.zoom(number, 0.7 + 0.3 * arrived, (1 - arrived) * -8);
      stage.shape(oval(number.x, number.y, 205), { fill, solid: true });
      stage.words(
        `${part}/${parts}`,
        { ...number, width: 330, height: 230 },
        {
          size: 170,
          align: 'center',
          on: fill,
          family: stage.style.display.family
        }
      );
    });
    stage.display(series, name, { size: 84, align: 'center' });

    if (parts > MOST_DOTS) return;

    const gap = Math.min(60, dots.width / parts);

    for (let index = 0; index < parts; index += 1) {
      stage.shape(oval(dots.x + (index - (parts - 1) / 2) * gap, dots.y, gap * 0.28), {
        ...(index < part && { fill }),
        solid: true
      });
    }
  }
});
