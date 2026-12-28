import { z } from 'zod';

import { FRAME } from '../../drawing/support/canvas.ts';
import { settle } from '../../drawing/support/motion.ts';
import { oval, rows, split } from '../../drawing/support/outline.ts';
import type { Box } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, pictureNumber, spokenList } from './define-scene.ts';

const across = z.number().min(0).max(100);

/** Shows a picture on a mount, as large as its proportions allow. Returns where it ended up. */
function mounted(stage: Stage, picture: number, room: Box, tilt = 0): Box {
  const ratio = stage.proportions(picture);
  const width = Math.min(room.width - 36, (room.height - 36) * ratio);
  const box = { ...room, width, height: width / ratio };

  stage.canvas.save();
  stage.zoom(box, 1, tilt);
  stage.surface({ ...box, width: width + 36, height: box.height + 36 }, stage.style.sheet, true);
  stage.picture(picture, box, { zoom: 1 });
  stage.canvas.restore();

  return box;
}

export const pictures = {
  full_picture: defineScene({
    use: 'to fill the frame with one picture from the material.',
    fields: { picture: pictureNumber, title: shown(50, 'What the picture shows.') },
    draw(stage: Stage, { picture, title }) {
      const wide = stage.proportions(picture) > 0.9;

      if (wide) {
        const [head, body] = split({ x: 360, y: 575, width: 660, height: 950 }, 0.26, 24);

        stage.display(title, head, { size: 96, sits: 'bottom' });
        stage.picture(picture, { ...body, width: FRAME.width });

        return;
      }

      stage.picture(picture, { x: 360, y: 640, ...FRAME });
      stage.card(title, { x: 360, y: 940, width: 600, height: 190 }, { size: 62, align: 'center' });
    }
  }),

  picture_detail: defineScene({
    use: 'to point at one part of a picture.',
    fields: {
      picture: pictureNumber,
      x: across.describe('Where the detail is, from 0 at the left edge to 100 at the right.'),
      y: across.describe('Where the detail is, from 0 at the top edge to 100 at the bottom.'),
      label: shown(40, 'What the detail is.')
    },
    draw(stage: Stage, { picture, x, y, label }) {
      const box = mounted(stage, picture, { x: 360, y: 470, width: 660, height: 720 });
      const at = {
        x: box.x + (x / 100 - 0.5) * box.width,
        y: box.y + (y / 100 - 0.5) * box.height
      };
      const found = settle((stage.moment.time - 0.5) / 0.6);
      const card = { x: 360, y: 950, width: 560, height: 170 };

      if (found <= 0) return;

      const ring = 58 + 60 * (1 - found);

      for (const [width, colour] of [
        [18, '#ffffff'],
        [9, '#e0341c']
      ] as const) {
        stage.canvas.strokeStyle = colour;
        stage.canvas.lineWidth = width;
        stage.canvas.stroke(new Path2D(oval(at.x, at.y, ring)));
      }

      stage.line(
        [
          { x: at.x, y: at.y + ring },
          { x: at.x, y: card.y - 85 }
        ],
        found,
        '#e0341c',
        9
      );
      stage.card(label, card, { size: 56, align: 'center', fill: stage.tint(1) });
    }
  }),

  two_pictures: defineScene({
    use: 'to compare two pictures.',
    fields: {
      first: pictureNumber,
      second: pictureNumber,
      first_label: shown(30, 'What the first one shows.'),
      second_label: shown(30, 'What the second one shows.')
    },
    draw(stage: Stage, { first, second, first_label, second_label }) {
      const sides = [
        { picture: first, label: first_label, x: 330, y: 300, tilt: -2.5, fill: stage.tint(0) },
        { picture: second, label: second_label, x: 390, y: 790, tilt: 2, fill: stage.tint(1) }
      ];

      for (const [index, { picture, label, x, y, tilt, fill }] of sides.entries())
        stage.reveal(index, 2, { x, y, width: 580, height: 440 }, () => {
          const box = mounted(stage, picture, { x, y, width: 580, height: 430 }, tilt);

          stage.card(
            label,
            { x: index ? 430 : 290, y: box.y + box.height / 2 + 10, width: 460, height: 116 },
            { size: 42, align: 'center', fill }
          );
        });
    }
  }),

  picture_notes: defineScene({
    use: 'to say several things about one picture.',
    fields: {
      picture: pictureNumber,
      notes: spokenList({ text: shown(50, 'One thing about the picture.') }, 'The notes.')
    },
    list: { field: 'notes', most: 3 },
    draw(stage: Stage, { picture, notes }) {
      stage.picture(picture, { x: 360, y: 270, width: FRAME.width, height: 540 });

      const places = rows({ x: 360, y: 815, width: 616, height: 480 }, notes.length, 20, 150);

      for (const [index, { text }] of notes.entries()) {
        const box = places[index]!;

        stage.reveal(index, notes.length, box, () =>
          stage.card(text, box, {
            size: 48,
            align: 'left',
            fill: stage.tint(stage.moment.first + index)
          })
        );
      }
    }
  })
};
