import type { Stage } from '../../drawing/support/stage.ts';

/** What is still empty, faint behind what fills it. */
export function faint(stage: Stage, outline: string): void {
  stage.canvas.fillStyle = `${stage.ground.ink}2b`;
  stage.canvas.fill(new Path2D(outline));
}

/** Keeps the place of an entry until the narrator reaches it, so a scene never starts out empty. */
export function drawPlaceholder(stage: Stage, index: number, count: number, outline: string): void {
  if (stage.progress(index, count) <= 0) faint(stage, outline);
}
