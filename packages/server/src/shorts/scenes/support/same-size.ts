import { setText } from '../../drawing/support/lettering.ts';
import type { Box } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import type { FontFamily } from '../../drawing/support/style.ts';

/** The look a group of texts would like to have. */
export interface Wanted {
  /** The size to use when there is room for it. */
  readonly size: number;
  readonly family?: FontFamily | undefined;
}

/** How often the size is tried again after a text turned out not to fit. */
const TRIES = 4;

/**
 * The largest size at which every text fits a room of its own. Texts next to each other are set in
 * it, or a short one would look more important than a long one.
 */
export function sameSize(
  { canvas, style }: Stage,
  texts: readonly string[],
  room: Pick<Box, 'width' | 'height'>,
  { size: largest, family }: Wanted
): number {
  const scale = family ? 1 : style.body.scale;
  let size = largest * scale;

  // A smaller size lets more words stay whole, which can take the longest text down once more.
  for (let tried = 0; tried < TRIES; tried++) {
    const wanted = { size, family: family ?? style.body.family };
    const smallest = Math.min(...texts.map((text) => setText(canvas, text, room, wanted).size));

    if (smallest === size) break;

    size = smallest;
  }

  return size / scale;
}

/**
 * The same, but smaller where that keeps every text on one line, as a calculation should be. Below
 * `least`, two larger lines are easier to read than one.
 */
export function oneLineSize(
  stage: Stage,
  texts: readonly string[],
  room: Pick<Box, 'width' | 'height'>,
  wanted: Wanted & { readonly family: FontFamily; readonly least: number }
): number {
  for (let size = wanted.size; size >= wanted.least; size -= 4) {
    const set = texts.map((text) =>
      setText(stage.canvas, text, room, { size, family: wanted.family })
    );

    if (set.every((text) => text.lines.length === 1 && text.size === size)) return size;
  }

  return sameSize(stage, texts, room, wanted);
}
