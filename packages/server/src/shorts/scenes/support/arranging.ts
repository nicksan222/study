import { split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import type { Stage, WordOptions } from '../../drawing/support/stage.ts';
import { findSymbol } from '../../drawing/support/symbols.ts';

/** Whether there is a drawing for what a scene asks to have drawn. */
export const hasDrawing = (drawing: string | undefined) =>
  drawing !== undefined && findSymbol(drawing) !== undefined;

/** Where a drawing and its words go in a box: next to each other in a wide one, or stacked. */
export function beside(box: Box): { pictured: Box; written: Box; wide: boolean } {
  const wide = box.width > box.height * 1.6;
  const share = wide ? Math.min(0.3, box.height / box.width) : 0.56;
  const [pictured, written] = split(box, share, {
    gap: wide ? 28 : 12,
    side: wide ? 'across' : 'down'
  });

  return { pictured, written, wide };
}

/** A dot that runs round the edge of part `index` for as long as the narrator is on it. */
export function traced(stage: Stage, index: number, count: number, box: Box): void {
  const [left, top] = [box.x - box.width / 2, box.y - box.height / 2];
  const [right, bottom] = [left + box.width, top + box.height];
  const start = { x: left, y: top };
  const edge = [
    start,
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
    start
  ];
  const nextPart = index + 1 < count ? stage.progress(index + 1, count) : 0;
  // A line that is not complete has no dot, so this takes it away once the next part comes.
  const progress = stage.progress(index, count) - nextPart * 0.1;

  stage.travel(edge, progress, { radius: 11, seconds: 5, seed: index });
}

/**
 * Words with a drawing beside them in a wide box, or above them in a taller one. When no drawing
 * matches, the words have the whole box.
 */
export function illustrated(
  stage: Stage,
  box: Box,
  text: string,
  { drawing, ...options }: WordOptions & { drawing?: string | undefined }
): void {
  const { pictured, written, wide } = beside(box);
  const size = Math.min(pictured.width, pictured.height, 280);
  const colours = options.on
    ? { line: stage.on(options.on), shade: stage.style.sheet }
    : { shade: stage.tint(1) };
  const drawn = stage.symbol(drawing, { x: pictured.x, y: pictured.y, size }, colours);

  stage.words(text, drawn ? written : box, {
    align: drawn && wide ? 'left' : 'center',
    ...options
  });
}
