import type { Box } from '../../drawing/support/layout.ts';
import type { Stage } from '../../drawing/support/stage.ts';

/** The paper that shows around a mounted picture. */
export const MOUNT = 18;

/** The largest box with the proportions of the picture that fits in a room. */
export function fitted(stage: Stage, picture: number, room: Box): Box {
  const ratio = stage.proportions(picture);
  const width = Math.min(room.width, room.height * ratio);

  return { ...room, width, height: width / ratio };
}

/**
 * Fills a box with a picture. One of quite another shape is shown whole on a darkened copy of
 * itself, because what the narrator talks about could be in the part that is cut off.
 */
export function framed(stage: Stage, picture: number, box: Box): void {
  const misfit = stage.proportions(picture) / (box.width / box.height);
  const nearlyFits = misfit > 0.75 && misfit < 1.35;

  stage.picture(picture, box, { zoom: 1.05 });

  if (nearlyFits) return;

  stage.canvas.fillStyle = '#0b1020b8';
  stage.canvas.fillRect(box.x - box.width / 2, box.y - box.height / 2, box.width, box.height);
  stage.picture(picture, fitted(stage, picture, box), { zoom: 1 });
}
