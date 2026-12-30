import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import { columns, inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { sway } from '../../drawing/support/motion.ts';
import { oval, rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { traced } from './arranging.ts';
import { defineScene, spokenList, title } from './define-scene.ts';
import { arranged, body, heading, matching, widthOf } from './same-size.ts';
import { faint, waiting } from './waiting.ts';

/** How far the tab of a folder goes on behind its front, so no gap shows at rounded corners. */
const TUCK = 14;

export const groups = defineScene({
  use: 'to sort things into kinds.',
  fields: {
    title,
    groups: spokenList(
      {
        name: shown(18, 'The kind.'),
        members: z
          .array(shown(18, 'Something of that kind.'))
          .min(1)
          .max(3)
          .describe('What belongs to it.')
      },
      'The kinds.'
    )
  },
  list: {
    field: 'groups',
    most: 3,
    read: ({ name, members }) => [name, ...members]
  },
  draw(stage: Stage, { title: name, groups: kinds }) {
    // Every group is a folder: its name on the tab, what belongs to it on the front.
    const folders = rows(stage.title(name, 130), kinds.length, { gap: 18, tallest: 340 }).map(
      (place, index) => {
        const [tab, front] = split(place, 0.28);

        return {
          tab,
          front,
          members: arranged(stage, kinds[index]!.members, inset(front, 20, TUCK), body(stage, 110))
        };
      }
    );
    const names = matching(
      stage,
      kinds.map((kind, index) => [kind.name, inset(folders[index]!.tab, 18, 4)]),
      heading(stage, 80)
    );
    const type = matching(
      stage,
      folders.flatMap(({ members }) => members),
      body(stage, 110)
    );

    for (const [index, kind] of kinds.entries()) {
      const { tab, front, members } = folders[index]!;
      const fill = stage.tint(stage.moment.first + index);
      const width = widthOf(stage, [kind.name, inset(tab, 18, 4)], names) + 40;
      const label = { ...tab, x: tab.x - (tab.width - width) / 2, width };

      waiting(stage, index, kinds.length, rectangle(front, stage.style.corner));
      stage.reveal(index, kinds.length, front, () => {
        filed(stage, front, tab.width - width, 6 + 10 * stage.emphasis(index, kinds.length));
        stage.surface({ ...label, y: label.y + TUCK / 2, height: label.height + TUCK }, fill, true);
        stage.surface(front, stage.style.sheet, true);
        stage.words(kind.name, inset(label, 18, 4), { ...names, on: fill });

        for (const [member, cell] of members)
          stage.words(member, cell, { ...type, align: 'center', on: stage.style.sheet });
      });
    }
  }
});

/** A page in a folder, looking out beside its tab and moving up and down a little. */
function filed(stage: Stage, front: Box, room: number, lift: number): void {
  const width = Math.min(170, room - 34);

  if (width < 24) return;

  const page = {
    x: front.x + front.width / 2 - 22 - width / 2,
    y: front.y - front.height / 2 + 12,
    width,
    height: 60
  };
  const written = { ...page, y: page.y - 18, width: width * 0.8, height: 5 };

  apart(stage.canvas, () => {
    stage.canvas.translate(
      0,
      -stage.awake * (lift + 4 * sway(stage.moment.time, { every: 3, seed: front.y }))
    );
    stage.shape(rectangle(page, 6), { fill: stage.style.sheet, solid: true });
    faint(stage, rectangle(written, 2));
  });
}

/** Where the trunk of a tree runs down the frame. */
const TRUNK = 78;

const rightOf = ({ x, y, width }: Box): Point => ({ x: x + width / 2, y });

const leftOf = ({ x, y, width }: Box): Point => ({ x: x - width / 2, y });

interface Branch {
  readonly name: string;
  readonly children: readonly string[];
}

/** The places of the branches when each name gets that share of the width, and their lettering. */
function grownAt(stage: Stage, branches: readonly Branch[], room: Box, share: number) {
  const places = rows(room, branches.length, { gap: 16, tallest: 300 }).map((place, index) => {
    const { children } = branches[index]!;
    const [side, rest] = split(place, children.length ? share : 1, { gap: 40, side: 'across' });

    return {
      place,
      label: { ...side, height: Math.min(190, side.height) },
      leaves: rows(rest, children.length, { gap: 7, tallest: 130 }).map(
        (leaf, child) => [children[child]!, leaf] as const
      )
    };
  });
  const names = matching(
    stage,
    branches.map(({ name }, index) => [name, inset(places[index]!.label, 16, 10)]),
    body(stage, 96)
  );
  const type = matching(
    stage,
    places.flatMap(({ leaves }) => leaves),
    // What a kind divides into never looks more important than the kind.
    names
  );

  return { places, names, type };
}

/** Shares the width between names and what they divide into so that both are easy to read. */
function grown(stage: Stage, branches: readonly Branch[], room: Box) {
  const smallest = ({ names, type }: ReturnType<typeof grownAt>) => Math.min(names.size, type.size);

  return [0.42, 0.48, 0.54]
    .map((share) => grownAt(stage, branches, room, share))
    .reduce((best, next) => (smallest(next) > smallest(best) ? next : best));
}

export const tree = defineScene({
  use: 'to show how one thing divides into kinds, and those into others.',
  fields: {
    root: shown(28, 'What is divided.'),
    branches: spokenList(
      {
        name: shown(18, 'A kind.'),
        children: z
          .array(shown(18, 'What that kind divides into.'))
          .max(3)
          .describe('Its own kinds, or none.')
      },
      'The kinds.'
    )
  },
  list: {
    field: 'branches',
    most: 3,
    read: ({ name, children }) => [name, ...children]
  },
  draw(stage: Stage, { root, branches }) {
    const head = { x: 360, y: 180, width: 616, height: 160 };
    const room = { x: 385, y: 673, width: 566, height: 754 };
    const { places, names, type } = grown(stage, branches, room);

    for (const [index, { name }] of branches.entries()) {
      const { place, label, leaves } = places[index]!;
      const fill = stage.tint(stage.moment.first + index + 1);
      const drawn = stage.progress(index, branches.length, 0.5);
      const bend = { x: TRUNK, y: label.y };

      stage.line(
        [{ x: TRUNK, y: index ? places[index - 1]!.label.y : head.y }, bend, leftOf(label)],
        drawn,
        stage.ground.ink,
        8
      );
      stage.travel([{ x: TRUNK, y: head.y }, bend, leftOf(label)], drawn, {
        colour: fill,
        radius: 12,
        seconds: 3.4,
        seed: index
      });
      waiting(stage, index, branches.length, rectangle(label, stage.style.corner));
      stage.reveal(index, branches.length, place, () => {
        for (const [child, leaf] of leaves) {
          twig(stage, rightOf(label), leftOf(leaf), fill);
          stage.words(child, leaf, { ...type, align: 'left' });
        }

        stage.surface(label, fill, true);
        stage.words(name, inset(label, 16, 10), { ...names, on: fill });
      });
    }

    stage.surface(head, stage.tint(0), true);
    stage.display(root, inset(head, 24, 12), { size: 100, align: 'center', on: stage.tint(0) });
  }
});

/** The line from a kind to one of the things it divides into. */
function twig(stage: Stage, from: Point, to: Point, colour: string): void {
  const end = { x: to.x - 16, y: to.y };

  stage.line([from, end], 1, stage.ground.ink, 5);
  stage.shape(oval(end.x, end.y, 6), { fill: stage.ground.ink, solid: true });
  stage.travel([from, end], stage.awake, { colour, radius: 9, seed: to.y });
}

export const matrix = defineScene({
  use: 'to cross two questions with two answers each, giving four cases.',
  fields: {
    columns: z
      .array(shown(18, 'A column heading.'))
      .length(2)
      .describe('The answers to the first question.'),
    rows: z
      .array(shown(18, 'A row heading.'))
      .length(2)
      .describe('The answers to the second question.'),
    cells: z.array(shown(40, 'What that case is.')).length(4).describe('The cases, row by row.')
  },
  draw(stage: Stage, { columns: across, rows: down, cells }) {
    const tops = columns({ x: 360, y: 157, width: 616, height: 114 }, 2, { gap: 20 }).map((top) =>
      inset(top, 6, 0)
    );
    const bands = rows({ x: 360, y: 635, width: 616, height: 830 }, 2, { gap: 26 }).map((band) =>
      split(band, 0.21, { gap: 12 })
    );
    const boxes = bands.flatMap(([, cases]) => columns(cases, 2, { gap: 16 }));
    const labels = matching(
      stage,
      [
        ...across.map((name, index) => [name, tops[index]!] as const),
        ...down.map((name, index) => [name, inset(bands[index]![0], 14, 5)] as const)
      ],
      heading(stage, 72)
    );
    const type = matching(
      stage,
      cells.map((cell, index) => [cell, inset(boxes[index]!, 14)]),
      body(stage, 100)
    );

    for (const [index, name] of across.entries()) stage.words(name, tops[index]!, labels);

    for (const [index, name] of down.entries()) {
      const [strip] = bands[index]!;

      stage.surface(strip, stage.style.sheet, true);
      stage.words(name, inset(strip, 14, 5), { ...labels, on: stage.style.sheet });
    }

    for (const [index, cell] of cells.entries()) {
      const box = boxes[index]!;
      const fill = stage.tint(index);

      waiting(stage, index, cells.length, rectangle(box, stage.style.corner));
      stage.reveal(index, cells.length, box, () => {
        stage.surface(box, fill);
        stage.words(cell, inset(box, 14), { ...type, on: fill });
        traced(stage, index, cells.length, box);
      });
    }
  }
});
