import { z } from 'zod';

import { apart, FRAME } from '../../drawing/support/canvas.ts';
import { inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { pulse, settle, sway } from '../../drawing/support/motion.ts';
import { oval, polygon, rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { swelling } from './attention.ts';
import { defineScene, pictureNumber, spokenList } from './define-scene.ts';
import { between, BOTTOM, loud, TOP } from './room.ts';
import { sameSize } from './same-size.ts';

const across = z.number().min(0).max(100);

/** Pictures come in any colour, so what points at them is red on white, which shows on all. */
const POINTER = '#e0341c';

/** The paper that shows around a mounted picture. */
const MOUNT = 18;

/** The largest box with the proportions of the picture that fits in a room. */
function fitted(stage: Stage, picture: number, room: Box): Box {
  const ratio = stage.proportions(picture);
  const width = Math.min(room.width, room.height * ratio);

  return { ...room, width, height: width / ratio };
}

/**
 * Fills a box with a picture. One of quite another shape is shown whole on a darkened copy of
 * itself, because what the narrator talks about could be in the part that is cut off.
 */
function framed(stage: Stage, picture: number, box: Box): void {
  const misfit = stage.proportions(picture) / (box.width / box.height);

  stage.picture(picture, box, { zoom: 1.05 });

  if (misfit > 0.75 && misfit < 1.35) return;

  stage.canvas.fillStyle = '#0b1020b8';
  stage.canvas.fillRect(box.x - box.width / 2, box.y - box.height / 2, box.width, box.height);
  stage.picture(picture, fitted(stage, picture, box), { zoom: 1 });
}

function ring(stage: Stage, { x, y }: Point, radius: number): void {
  for (const [width, colour] of [
    [20, '#ffffff'],
    [10, POINTER]
  ] as const) {
    stage.canvas.strokeStyle = colour;
    stage.canvas.lineWidth = width;
    stage.canvas.stroke(new Path2D(oval(x, y, radius)));
  }
}

const LENS = 165;

const MAGNIFIED = 2.2;

/** The beam from the ring around a detail to the lens that enlarges it. The detail stays clear. */
function beam(stage: Stage, from: Point, to: Point, radius: number): void {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const [x, y] = [(from.y - to.y) / length, (to.x - from.x) / length];
  const beside = (at: Point, by: number) => ({ x: at.x + x * by, y: at.y + y * by });

  apart(stage.canvas, () => {
    const everything = { ...AREA, width: FRAME.width * 2, height: FRAME.height * 2 };

    stage.canvas.clip(new Path2D(rectangle(everything) + oval(from.x, from.y, radius)), 'evenodd');
    stage.canvas.fillStyle = '#ffffff80';
    stage.canvas.fill(
      new Path2D(
        polygon([beside(from, radius), beside(to, LENS), beside(to, -LENS), beside(from, -radius)])
      )
    );
  });
}

/**
 * Where a picture and the lens over it go. Under a wide picture there is room for the lens. A tall
 * one takes all the room, and the lens covers the corner furthest from the detail.
 */
function detailPlaces(stage: Stage, picture: number, detail: Point) {
  const wide = stage.proportions(picture) > 1.1;
  const room = { ...AREA, y: wide ? 306 : 482, height: wide ? 412 : 764 };
  const mount = fitted(stage, picture, inset(room, MOUNT));
  const edge = AREA.width / 2 - LENS - 10;

  return {
    mount,
    lens: {
      x: AREA.x + (detail.x > 0.5 ? -edge : edge),
      y: wide || detail.y <= 0.5 ? 696 : 275
    }
  };
}

/** Keeps a ring on its picture, just as the lens never shows anything beyond its edge. */
const onPicture = (centre: number, length: number, share: number, radius: number) => {
  const most = Math.max(0, length / 2 - radius);

  return centre + Math.min(most, Math.max(-most, (share - 0.5) * length));
};

/** A picture on a coloured mount with its label written on it: beside a tall picture, else below. */
function labelled(stage: Stage, { picture, label, box, fill, mirrored }: PictureLabel): void {
  const inside = inset(box, MOUNT + 4);
  const tall = stage.proportions(picture) < 0.8;
  const [one, other] = tall
    ? split(inside, 0.5, { gap: 20, side: 'across' })
    : split(inside, 0.74, { gap: 14 });
  const [place, words] = tall && mirrored ? [other, one] : [one, other];

  stage.surface(box, fill, true);
  stage.words(label, words, { size: 76, on: fill });
  framed(stage, picture, place);
}

interface PictureLabel {
  readonly picture: number;
  readonly label: string;
  readonly box: Box;
  readonly fill: string;
  /** Puts the picture on the right of its label. */
  readonly mirrored: boolean;
}

export const pictures = {
  full_picture: defineScene({
    use: 'to fill the frame with one picture from the material.',
    fields: { picture: pictureNumber, title: shown(50, 'What the picture shows.') },
    draw(stage: Stage, { picture, title }) {
      const ratio = stage.proportions(picture);
      const natural = FRAME.width / ratio;

      if (ratio <= 0.9) {
        const height = Math.min(FRAME.height, natural);

        stage.picture(
          picture,
          { x: 360, y: height / 2, width: FRAME.width, height },
          { zoom: 1.05 }
        );
        stage.card(title, between(BOTTOM - 200, BOTTOM), { size: 90, align: 'center' });

        return;
      }

      const height = Math.min(690, Math.max(430, natural));
      const top = BOTTOM - height;

      stage.display(title, between(TOP, top - 40), { size: loud(stage) });
      framed(stage, picture, { x: 360, y: top + height / 2, width: FRAME.width, height });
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
      const focus = { x: x / 100, y: y / 100 };
      const { mount, lens } = detailPlaces(stage, picture, focus);
      const radius = LENS / MAGNIFIED;
      const at = {
        x: onPicture(mount.x, mount.width, focus.x, radius),
        y: onPicture(mount.y, mount.height, focus.y, radius)
      };
      const { time } = stage.moment;
      const found = settle((time - 0.4) / 0.6);
      const box = { ...lens, width: LENS * 2, height: LENS * 2 };

      stage.surface(inset(mount, -MOUNT), stage.style.sheet, true);
      stage.picture(picture, mount, { zoom: 1 });

      if (found <= 0) return;

      apart(stage.canvas, () => {
        stage.canvas.globalAlpha *= found;
        beam(stage, at, lens, radius);
        ring(stage, at, radius * (2 - found) + 7 * stage.awake * pulse(time, { every: 1.6 }));
        stage.zoom(lens, 0.6 + 0.4 * found);
        ring(stage, lens, LENS);
        stage.canvas.clip(new Path2D(oval(lens.x, lens.y, LENS)));
        stage.picture(picture, box, {
          focus,
          zoom: Math.max(1, (MAGNIFIED * Math.min(mount.width, mount.height)) / (LENS * 2))
        });
      });
      stage.card(label, between(BOTTOM - 160, BOTTOM), {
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
        { picture: first, label: first_label, tilt: -1.2 },
        { picture: second, label: second_label, tilt: 1.2 }
      ];
      const places = rows(AREA, 2, { gap: 30 });

      for (const [index, { picture, label, tilt }] of sides.entries()) {
        const box = inset(places[index]!, 4, 0);

        stage.reveal(index, 2, box, () => {
          stage.zoom(
            box,
            1,
            tilt + 0.4 * stage.awake * sway(stage.moment.time, { every: 4.5, seed: index })
          );
          labelled(stage, {
            picture,
            label,
            box,
            fill: stage.tint(index),
            mirrored: index === 1
          });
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
      framed(stage, picture, { x: 360, y: 255, width: FRAME.width, height: 510 });

      const places = rows({ ...AREA, y: 797, height: 506 }, notes.length, {
        gap: 16,
        tallest: 200
      }).map((box) => [box, ...split(box, 0.16, { gap: 26, side: 'across' })] as const);
      const size = sameSize(
        stage,
        notes.map(({ text }) => text),
        places[0]![2],
        { size: 72 }
      );

      for (const [index, { text }] of notes.entries()) {
        const [box, side, rest] = places[index]!;
        const number = stage.moment.first + index;

        stage.reveal(index, notes.length, box, () => {
          swelling(stage, index, notes.length, side, () =>
            stage.badge(String(number + 1), side, stage.tint(number), 92)
          );
          stage.words(text, rest, { size, align: 'left' });
        });
      }
    }
  })
};
