/** What shows that someone is thinking: a cloud, bubbles that rise to it, and a question mark. */

import { apart } from '../../drawing/support/canvas.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { ease, loop, sway } from '../../drawing/support/motion.ts';
import { at, outlineFrom, oval } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { questionMark } from './marks.ts';

const PUFFS = 11;

/** The outline of a cloud that fills a box: puffs that bulge out between points on an oval. */
function cloudIn({ x, y, width, height }: Box): string {
  const bulge = 34;
  const [across, down] = [width / 2 - bulge, height / 2 - bulge];
  const startOf = (puff: number) => {
    const angle = (puff / PUFFS) * Math.PI * 2 - 0.3;

    return at(x + Math.cos(angle) * across, y + Math.sin(angle) * down);
  };
  let cloud = outlineFrom(startOf(0));

  for (let puff = 0; puff < PUFFS; puff++)
    cloud = cloud.arc({ across: 88, down: 80, to: startOf(puff + 1) });

  return cloud.closed();
}

/** A cloud that breathes: it widens as it sinks and narrows as it rises. */
export function thoughtCloud(stage: Stage, cloud: Box, fill: string): void {
  const breath = 0.025 * stage.awake * sway(stage.moment.time, { every: 3.2 });

  apart(stage.canvas, () => {
    stage.canvas.translate(cloud.x, cloud.y);
    stage.canvas.scale(1 + breath, 1 - 1.2 * breath);
    stage.canvas.translate(-cloud.x, -cloud.y);
    stage.shape(cloudIn(cloud), { fill, solid: true });
  });
}

/** The bubbles that rise from a head into its thought, growing on the way, one after the other. */
export function risingBubbles(stage: Stage, from: Point, to: Point, fill: string): void {
  const count = 3;

  for (let index = 0; index < count; index++) {
    const way = loop(stage.moment.time / 4.2 + index / count, { every: 1 });
    const wobble = 14 * Math.sin(way * Math.PI * 2);
    const appearing = ease(way / 0.15);
    const vanishing = ease((1 - way) / 0.12);
    const grown = (0.4 + 0.6 * way) * appearing * vanishing;

    apart(stage.canvas, () => {
      stage.canvas.translate(
        from.x + (to.x - from.x) * way + wobble,
        from.y + (to.y - from.y) * way
      );
      stage.canvas.scale(grown, grown);
      stage.shape(oval(0, 0, 32), { fill, solid: true });
    });
  }
}

/** A question mark that hangs in the air beside someone, bobbing and tilting. */
export function hangingDoubt(stage: Stage, middle: Point, size: number): void {
  const { time } = stage.moment;
  const bobbing = 9 * stage.awake * sway(time, { every: 3.4 });
  const tilting = 8 + 9 * stage.awake * sway(time, { every: 2.6, seed: 1 });

  apart(stage.canvas, () => {
    stage.canvas.translate(0, bobbing);
    stage.zoom(middle, 1, tilting);
    questionMark(stage, middle, size, stage.ground.accent);
  });
}
