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

/** The look a group of texts would like to have. */
export interface Wanted {
  /** The size to use when there is room for it. */
  readonly size: number;
  readonly family?: FontFamily | undefined;
}

/**
 * The largest size at which every text fits a room of its own, to give to `stage.words`. Texts next
 * to each other are set in it, or a short one would look more important than a long one.
 */
export function sameSize(
  stage: Stage,
  texts: readonly string[],
  room: Pick<Box, 'width' | 'height'>,
  { size, family }: Wanted
): number {
  const placements = texts.map((text) => [text, { x: 0, y: 0, ...room }] as const);

  if (family) return matching(stage, placements, { family, size }).size;

  return matching(stage, placements, body(stage, size)).size / stage.style.body.scale;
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
