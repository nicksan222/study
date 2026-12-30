import { z } from 'zod';

import { FRAME } from '../../drawing/support/canvas.ts';
import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { sway } from '../../drawing/support/motion.ts';
import { at } from '../../drawing/support/outline.ts';
import { AREA, BOTTOM, TOP } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { swelling } from './attention.ts';
import { defineScene, pictureNumber, spokenList } from './define-scene.ts';
import { framed, MOUNT } from './picture-frames.ts';
import { drawUnderLens, LENS_FROM } from './picture-lens.ts';
import { between, loud } from './room.ts';
import { sameSize } from './same-size.ts';

/** A place across or down a picture. */
const percentAlong = z.number().min(0).max(100);

interface PictureLabel {
  readonly picture: number;
  readonly label: string;
  readonly fill: string;
  /** The side of its label a tall picture is on. */
  readonly side: 'left' | 'right';
}

/** Where a picture and its label go: side by side for a tall picture, else the label below. */
function pictureAndLabel(inside: Box, tall: boolean, side: 'left' | 'right') {
  if (!tall) {
    const [place, words] = split(inside, 0.74, { gap: 14 });

    return { place, words };
  }

  const [left, right] = split(inside, 0.5, { gap: 20, side: 'across' });

  return side === 'left' ? { place: left, words: right } : { place: right, words: left };
}

/** A picture on a coloured mount with its label written on it. */
function labelled(stage: Stage, box: Box, { picture, label, fill, side }: PictureLabel): void {
  const tall = stage.proportions(picture) < 0.8;
  const { place, words } = pictureAndLabel(inset(box, MOUNT + 4), tall, side);

  stage.surface(box, fill, true);
  stage.words(label, words, { size: 76, on: fill });
  framed(stage, picture, place);
}

/** From the top of the frame down, as wide as the frame, with the title on a card over its foot. */
function drawTallPicture(stage: Stage, picture: number, title: string): void {
  const height = Math.min(FRAME.height, FRAME.width / stage.proportions(picture));

  stage.picture(picture, between(0, height, FRAME.width), { zoom: 1.05 });
  stage.card(title, between(BOTTOM - 200, BOTTOM), { size: 90, align: 'center' });
}

/** As wide as the frame, with the title above it. */
function drawWidePicture(stage: Stage, picture: number, title: string): void {
  const naturalHeight = FRAME.width / stage.proportions(picture);
  const height = Math.min(690, Math.max(430, naturalHeight));
  const top = BOTTOM - height;

  stage.display(title, between(TOP, top - 40), { size: loud(stage) });
  framed(stage, picture, between(top, BOTTOM, FRAME.width));
}

export const pictures = {
  full_picture: defineScene({
    use: 'to fill the frame with one picture from the material.',
    fields: { picture: pictureNumber, title: shown(50, 'What the picture shows.') },
    draw(stage: Stage, { picture, title }) {
      const draw = stage.proportions(picture) <= 0.9 ? drawTallPicture : drawWidePicture;

      draw(stage, picture, title);
    }
  }),

  picture_detail: defineScene({
    use: 'to point at one part of a picture.',
    fields: {
      picture: pictureNumber,
      x: percentAlong.describe('Where the detail is, from 0 at the left edge to 100 at the right.'),
      y: percentAlong.describe('Where the detail is, from 0 at the top edge to 100 at the bottom.'),
      label: shown(40, 'What the detail is.')
    },
    draw(stage: Stage, { picture, x, y, label }) {
      const cardTop = BOTTOM - 160;
      const detail = at(x / 100, y / 100);

      drawUnderLens(stage, picture, detail, cardTop);

      if (stage.moment.time > LENS_FROM)
        stage.card(label, between(cardTop, BOTTOM), {
          size: 84,
          align: 'center',
          fill: stage.tint(1)
        });
    }
  }),

  two_pictures: defineScene({
    use: 'to compare two pictures.',
    fields: {
      first: pictureNumber,
      second: pictureNumber,
      first_label: shown(24, 'What the first one shows.'),
      second_label: shown(24, 'What the second one shows.')
    },
    draw(stage: Stage, { first, second, first_label, second_label }) {
      const sides = [
        { picture: first, label: first_label, side: 'left', tilt: -1.2 },
        { picture: second, label: second_label, side: 'right', tilt: 1.2 }
      ] as const;
      const places = rows(AREA, sides.length, { gap: 30 });

      for (const [index, { tilt, ...labelledPicture }] of sides.entries()) {
        const box = inset(places[index]!, 4, 0);

        stage.reveal(index, sides.length, box, () => {
          const tipping = 0.4 * stage.awake * sway(stage.moment.time, { every: 4.5, seed: index });

          stage.zoom(box, 1, tilt + tipping);
          labelled(stage, box, { ...labelledPicture, fill: stage.tint(index) });
        });
      }
    }
  }),

  picture_notes: defineScene({
    use: 'to say several things about one picture.',
    fields: {
      picture: pictureNumber,
      notes: spokenList({ text: shown(40, 'One thing about the picture.') }, 'The notes.')
    },
    list: {
      field: 'notes',
      most: 3,
      read: ({ text }) => [text]
    },
    draw(stage: Stage, { picture, notes }) {
      const pictureBottom = 510;
      const room = between(pictureBottom + 34, BOTTOM);
      const lines = rows(room, notes.length, { gap: 16, tallest: 200 });
      const places = lines.map((line) => split(line, 0.16, { gap: 26, side: 'across' }));
      const texts = notes.map(({ text }) => text);
      const size = sameSize(stage, texts, places[0]![1], { size: 72 });

      framed(stage, picture, between(0, pictureBottom, FRAME.width));

      for (const [index, text] of texts.entries()) {
        const [mark, words] = places[index]!;
        const placeInList = stage.moment.first + index;

        stage.reveal(index, notes.length, lines[index]!, () => {
          swelling(stage, index, notes.length, mark, () =>
            stage.badge(String(placeInList + 1), mark, stage.tint(placeInList), 92)
          );
          stage.words(text, words, { size, align: 'left' });
        });
      }
    }
  })
};
