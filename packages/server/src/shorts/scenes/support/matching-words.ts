import { setText } from '../../drawing/support/lettering.ts';
import { columns, rows } from '../../drawing/support/outline.ts';
import type { Box } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import type { FontFamily } from '../../drawing/support/style.ts';

/** A text and the box it goes in. */
export type Placement = readonly [text: string, box: Box];

export interface Type {
  readonly family: FontFamily;
  readonly size: number;
}

/** What names and headings inside a scene are set in, at most `size` tall. */
export const heading = (stage: Stage, size: number): Type => ({
  family: stage.style.display.family,
  size
});

/** What everything else in a scene is set in, at most `size` tall. */
export const body = (stage: Stage, size: number): Type => ({
  family: stage.style.body.family,
  size: size * stage.style.body.scale
});

/**
 * The largest type, up to the one given, that fits every text in its box. Entries of one list then
 * look alike, however long each of them is.
 */
export function matching(stage: Stage, placements: readonly Placement[], largest: Type): Type {
  let type = largest;

  for (;;) {
    const { family, size } = type;
    const smallest = Math.min(
      size,
      ...placements.map(([text, box]) => setText(stage.canvas, text, box, type).size)
    );

    // Set again at the shared size, a text that needed broken words may come out smaller still.
    if (smallest === size) return type;

    type = { family, size: smallest };
  }
}

/** How wide a text comes out in its box. */
export const widthOf = (stage: Stage, [text, box]: Placement, type: Type): number =>
  setText(stage.canvas, text, box, type).width;

/** Shares a box out over the texts, in as many columns as let them be largest. */
export function arranged(
  stage: Stage,
  texts: readonly string[],
  box: Box,
  largest: Type
): readonly Placement[] {
  let best = { size: 0, placements: [] as readonly Placement[] };

  for (let across = texts.length; across > 0; across--) {
    const cells = rows(box, Math.ceil(texts.length / across), 4).flatMap((row, index) =>
      // The last row may hold fewer, which then share its whole width.
      columns(row, Math.min(across, texts.length - index * across), 24)
    );
    const placements = texts.map((text, index) => [text, cells[index]!] as const);
    const { size } = matching(stage, placements, largest);

    if (size > best.size) best = { size, placements };
  }

  return best.placements;
}
