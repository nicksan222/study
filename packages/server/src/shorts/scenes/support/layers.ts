import { apart } from '../../drawing/support/canvas.ts';
import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { setText } from '../../drawing/support/lettering.ts';
import { spell } from '../../drawing/support/motion.ts';
import { at, polygon } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, spokenList, title } from './define-scene.ts';
import { measure } from './room.ts';
import { heading, sameSize } from './same-size.ts';
import { waiting } from './waiting.ts';

/** A pile that gets narrower towards the top, with the first layer at the bottom. */
export const layers = defineScene({
  use: 'to show what rests on what: strata, levels of a system, a hierarchy.',
  fields: {
    title,
    layers: spokenList(
      { name: shown(20, 'The layer.'), note: shown(28, 'What it does.').optional() },
      'The layers, from the bottom one up.'
    )
  },
  list: {
    field: 'layers',
    most: 4,
    read: ({ name, note }) => [name, note]
  },
  draw(stage: Stage, { title: text, layers: entries }) {
    const count = entries.length;
    const boxes = rows(stage.title(text, 160), count, { gap: 10, tallest: 300 }).toReversed();
    const sizes = sizesFor(stage, entries, boxes[0]!);

    for (const [index, entry] of entries.entries()) {
      const box = boxes[index]!;
      const fill = stage.tint(index);
      const outline = layerOutline(box, index, count);

      waiting(stage, index, count, outline);
      stage.reveal(index, count, box, () => {
        pressed(stage, index, box, () => stage.shape(outline, { fill, solid: true }));
        writeLayer(stage, entry, { box, sizes, fill });
      });
    }
  }
});

interface Layer {
  readonly name: string;
  readonly note?: string | undefined;
}

interface Sizes {
  readonly name: number;
  readonly note: number;
}

/** Clear of the slanting sides. */
const wordsIn = (box: Box) => inset(box, 60, 6);

/** Where a name and the note under it go, at most. */
const nameAndNote = (box: Box) => split(wordsIn(box), 0.46);

function sizesFor(stage: Stage, entries: readonly Layer[], box: Box): Sizes {
  const [nameRoom, noteRoom] = nameAndNote(box);
  const names = entries.map(({ name }) => name);
  const notes = entries.flatMap(({ note }) => (note ? [note] : []));

  return {
    name: sameSize(stage, names, nameRoom, heading(stage, 90)),
    note: sameSize(stage, notes, noteRoom, { size: 64 })
  };
}

/** How much further in each side of the pile is at its top than at its foot. */
const LEAN = 52;

/** Every layer goes on where the one below it ends, so together they have straight sides. */
function layerOutline({ x, y, width, height }: Box, index: number, count: number): string {
  const slant = LEAN / count;
  const [top, bottom] = [y - height / 2, y + height / 2];
  const halfBottom = width / 2 - index * slant;

  return polygon([
    at(x - halfBottom + slant, top),
    at(x + halfBottom - slant, top),
    at(x + halfBottom, bottom),
    at(x - halfBottom, bottom)
  ]);
}

/** Lets the weight pass through the pile: each layer swells in turn, from the bottom one up. */
function pressed(stage: Stage, index: number, box: Box, draw: () => void): void {
  const swollen = stage.awake * spell(stage.moment.time - index * 0.4, { every: 3.6, share: 0.35 });

  apart(stage.canvas, () => {
    stage.zoom(box, 1 + 0.025 * swollen);
    draw();
  });
}

/** Writes the name in the middle of its layer, or the name and its note together. */
function writeLayer(
  stage: Stage,
  { name, note }: Layer,
  { box, sizes, fill }: { box: Box; sizes: Sizes; fill: string }
): void {
  const nameType = heading(stage, sizes.name);
  const looks = { align: 'center', on: fill } as const;

  if (!note) {
    stage.words(name, wordsIn(box), { ...nameType, ...looks });

    return;
  }

  const [nameRoom, noteRoom] = nameAndNote(box);
  const nameSet = setText(stage.canvas, name, nameRoom, nameType);
  const noteSet = measure(stage, note, noteRoom, { size: sizes.note });
  const emptyAbove = nameRoom.height - nameSet.height;
  const emptyBelow = noteRoom.height - noteSet.height;
  // The two meet where their rooms do, and move down together until the space around them is even.
  const down = (emptyBelow - emptyAbove) / 2;

  stage.words(
    name,
    { ...nameRoom, y: nameRoom.y + down },
    { ...nameType, ...looks, sits: 'bottom' }
  );
  stage.words(
    note,
    { ...noteRoom, y: noteRoom.y + down },
    { size: sizes.note, ...looks, sits: 'top' }
  );
}
