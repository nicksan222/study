import { split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import type { Stage, WordOptions } from '../../drawing/support/stage.ts';
import { findSymbol } from '../../drawing/support/symbols.ts';

/** Whether there is a drawing for what a scene asks to have drawn. */
export const hasSymbol = (drawing: string | undefined) =>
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
