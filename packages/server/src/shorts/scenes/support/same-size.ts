import { columns, rows } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { setText } from '../../drawing/support/lettering.ts';
import type { SetText } from '../../drawing/support/lettering.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import type { FontFamily } from '../../drawing/support/style.ts';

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

/** How words will come out in a room, for what is drawn before them and has to fit around them. */
export function measure(
  stage: Stage,
  text: string,
  room: Pick<Box, 'width' | 'height'>,
  { size, display = false }: { size: number; display?: boolean }
): SetText {
  const { family, leading } = stage.style.display;

  return setText(stage.canvas, text, room, display ? { family, leading, size } : body(stage, size));
}

/**
 * The largest type, up to the one given, that fits every text in its box. Entries of one list then
 * look alike, however long each of them is.
 */
export function matching(stage: Stage, placements: readonly Placement[], largest: Type): Type {
  const { family, size } = largest;
  const smallest = Math.min(
    size,
    ...placements.map(([text, box]) => setText(stage.canvas, text, box, largest).size)
  );

  if (smallest === size) return largest;

  // Set again at the shared size, a text that needed broken words may come out smaller still.
  return matching(stage, placements, { family, size: smallest });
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
    const rowCount = Math.ceil(texts.length / across);
    const cells = rows(box, rowCount, { gap: 4 }).flatMap((row, index) => {
      const remaining = texts.length - index * across;

      // The last row may hold fewer, which then share its whole width.
      return columns(row, Math.min(across, remaining), { gap: 24 });
    });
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

  // `stage.words` scales the usual lettering itself.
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
    const settings = texts.map((text) =>
      setText(stage.canvas, text, room, { size, family: wanted.family })
    );

    if (settings.every((set) => set.lines.length === 1 && set.size === size)) return size;
  }

  return sameSize(stage, texts, room, wanted);
}
