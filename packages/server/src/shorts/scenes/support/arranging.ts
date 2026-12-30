import { split } from '../../drawing/support/outline.ts';
import type { Box } from '../../drawing/support/outline.ts';
import type { Stage, WordOptions } from '../../drawing/support/stage.ts';

/** Where a drawing and its words go in a box: next to each other in a wide one, or stacked. */
export function beside(box: Box): { pictured: Box; written: Box; wide: boolean } {
  const wide = box.width > box.height * 1.6;
  const share = wide ? Math.min(0.36, box.height / box.width) : 0.56;
  const [pictured, written] = split(box, share, wide ? 28 : 12, wide ? 'across' : 'down');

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
  { drawing, ...options }: WordOptions & { drawing?: string | undefined } = {}
): void {
  const { pictured, written, wide } = beside(box);
  const drawn = stage.symbol(
    drawing,
    { x: pictured.x, y: pictured.y, size: Math.min(pictured.width, pictured.height, 280) },
    options.on ? { line: stage.on(options.on), shade: stage.style.sheet } : { shade: stage.tint(1) }
  );

  stage.words(text, drawn ? written : box, {
    align: drawn && wide ? 'left' : 'center',
    ...options
  });
}
