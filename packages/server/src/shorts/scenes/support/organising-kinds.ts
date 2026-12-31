import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import { columns, inset, rows, split } from '../../drawing/support/layout.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { sway } from '../../drawing/support/motion.ts';
import { oval, rectangle } from '../../drawing/support/outline.ts';
import type { Point } from '../../drawing/support/outline.ts';
import { BOTTOM, TOP } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { circledByDot } from './attention.ts';
import { leftOf, leftPart, rightOf, withoutLeft } from './box-parts.ts';
import { defineScene, spokenList, title } from './define-scene.ts';
import { between } from './room.ts';
import { arranged, body, heading, matching, widthOf } from './same-size.ts';
import { drawPlaceholder, faint } from './waiting.ts';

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
  draw(stage: Stage, { title: titleText, groups: kinds }) {
    const places = rows(stage.title(titleText, 130), kinds.length, { gap: 18, tallest: 340 });
    // Every group is a folder: its name on the tab, what belongs to it on the front.
    const folders = places.map((place, index) => {
      const kind = kinds[index]!;
      const [top, front] = split(place, 0.28);
      const members = arranged(stage, kind.members, inset(front, 20, 14), body(stage, 110));

      return { kind: kind.name, top, nameRoom: inset(top, 18, 4), front, members };
    });
    const names = matching(
      stage,
      folders.map(({ kind, nameRoom }) => [kind, nameRoom]),
      heading(stage, 80)
    );
    const type = matching(
      stage,
      folders.flatMap(({ members }) => members),
      body(stage, 110)
    );
    const { sheet, corner } = stage.style;

    for (const [index, { kind, top, nameRoom, front, members }] of folders.entries()) {
      const fill = stage.tint(stage.moment.first + index);
      const tab = leftPart(top, widthOf(stage, [kind, nameRoom], names) + 40);
      const tucked = { ...tab, y: tab.y + TUCK / 2, height: tab.height + TUCK };

      drawPlaceholder(stage, index, kinds.length, rectangle(front, corner));
      stage.reveal(index, kinds.length, front, () => {
        const lift = 6 + 10 * stage.emphasis(index, kinds.length);

        drawFiledPage(stage, front, { beside: top.width - tab.width, lift });
        stage.surface(tucked, fill, true);
        stage.surface(front, sheet, true);
        stage.words(kind, inset(tab, 18, 4), { ...names, on: fill });

        for (const [member, cell] of members)
          stage.words(member, cell, { ...type, align: 'center', on: sheet });
      });
    }
  }
});

/**
 * A page that looks out of a folder, in the room `beside` its tab, if there is enough. It moves up
 * and down a little, around `lift` above its place.
 */
function drawFiledPage(
  stage: Stage,
  front: Box,
  { beside, lift }: { beside: number; lift: number }
): void {
  const width = Math.min(170, beside - 34);

  if (width < 24) return;

  const page = {
    x: rightOf(front).x - 22 - width / 2,
    y: front.y - front.height / 2 + 12,
    width,
    height: 60
  };
  const lineOfText = { ...page, y: page.y - 18, width: width * 0.8, height: 5 };
  const drift = 4 * sway(stage.moment.time, { every: 3, seed: front.y });

  apart(stage.canvas, () => {
    stage.canvas.translate(0, -stage.awake * (lift + drift));
    stage.shape(rectangle(page, 6), { fill: stage.style.sheet, solid: true });
    faint(stage, rectangle(lineOfText, 2));
  });
}

/** Where the trunk of a tree runs down the frame. */
const TRUNK = 78;

interface Branch {
  readonly name: string;
  readonly children: readonly string[];
}

/** Places the branches so that each name gets that `share` of the width, and sets their lettering. */
function placeBranches(stage: Stage, branches: readonly Branch[], room: Box, share: number) {
  const places = rows(room, branches.length, { gap: 16, tallest: 300 });
  const placed = places.map((place, index) => {
    const { name, children } = branches[index]!;
    const [left, right] = split(place, children.length ? share : 1, { gap: 40, side: 'across' });
    const label = { ...left, height: Math.min(190, left.height) };
    const leaves = rows(right, children.length, { gap: 7, tallest: 130 });

    return {
      name,
      place,
      label,
      nameRoom: inset(label, 16, 10),
      leaves: children.map((child, position) => [child, leaves[position]!] as const)
    };
  });
  const names = matching(
    stage,
    placed.map(({ name, nameRoom }) => [name, nameRoom]),
    body(stage, 96)
  );
  const type = matching(
    stage,
    placed.flatMap(({ leaves }) => leaves),
    // What a kind divides into never looks more important than the kind.
    names
  );

  return { placed, names, type };
}

/** Shares the width between names and what they divide into so that both are easy to read. */
function placeReadably(stage: Stage, branches: readonly Branch[], room: Box) {
  const attempts = [0.42, 0.48, 0.54].map((share) => placeBranches(stage, branches, room, share));
  const smallest = ({ names, type }: (typeof attempts)[number]) => Math.min(names.size, type.size);

  return attempts.reduce((best, next) => (smallest(next) > smallest(best) ? next : best));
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
    const head = between(TOP, TOP + 160);
    const underHead = between(TOP + 196, BOTTOM);
    const rightOfTrunk = withoutLeft(underHead, 50);
    const { placed, names, type } = placeReadably(stage, branches, rightOfTrunk);
    let trunkFrom = head.y;

    for (const [index, { name, place, label, nameRoom, leaves }] of placed.entries()) {
      const fill = stage.tint(stage.moment.first + index + 1);
      const drawn = stage.progress(index, branches.length, 0.5);
      const fork = { x: TRUNK, y: label.y };
      const dot = { colour: fill, radius: 12, seconds: 3.4, seed: index };

      // The trunk grows on from the branch before, but the dot comes all the way from the head.
      stage.line([{ x: TRUNK, y: trunkFrom }, fork, leftOf(label)], drawn, stage.ground.ink, 8);
      stage.travel([{ x: TRUNK, y: head.y }, fork, leftOf(label)], drawn, dot);
      trunkFrom = fork.y;

      drawPlaceholder(stage, index, branches.length, rectangle(label, stage.style.corner));
      stage.reveal(index, branches.length, place, () => {
        for (const [child, leaf] of leaves) {
          drawTwig(stage, rightOf(label), leftOf(leaf), fill);
          stage.words(child, leaf, { ...type, align: 'left' });
        }

        stage.surface(label, fill, true);
        stage.words(name, nameRoom, { ...names, on: fill });
      });
    }

    stage.surface(head, stage.tint(0), true);
    stage.display(root, inset(head, 24, 12), { size: 100, align: 'center', on: stage.tint(0) });
  }
});

/** The line from a kind to one of the things it divides into, with a dot at its end. */
function drawTwig(stage: Stage, from: Point, leaf: Point, colour: string): void {
  const end = { x: leaf.x - 16, y: leaf.y };

  stage.line([from, end], 1, stage.ground.ink, 5);
  stage.shape(oval(end.x, end.y, 6), { fill: stage.ground.ink, solid: true });
  stage.travel([from, end], stage.awake, { colour, radius: 9, seed: leaf.y });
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
    const headings = between(TOP, TOP + 114);
    const table = between(TOP + 120, BOTTOM);
    const tops = columns(headings, 2, { gap: 20 }).map((top) => inset(top, 6, 0));
    // Each half has a strip with the name of the row, and two cases under it.
    const halves = rows(table, 2, { gap: 26 }).map((half) => split(half, 0.21, { gap: 12 }));
    const strips = halves.map(([strip]) => strip);
    const boxes = halves.flatMap(([, cases]) => columns(cases, 2, { gap: 16 }));

    const columnNames = across.map((name, index) => [name, tops[index]!] as const);
    const rowNames = down.map((name, index) => [name, inset(strips[index]!, 14, 5)] as const);
    const cases = cells.map((cell, index) => [cell, inset(boxes[index]!, 14)] as const);
    const labels = matching(stage, [...columnNames, ...rowNames], heading(stage, 72));
    const type = matching(stage, cases, body(stage, 100));

    for (const [name, room] of columnNames) stage.words(name, room, labels);

    for (const [index, [name, room]] of rowNames.entries()) {
      stage.surface(strips[index]!, stage.style.sheet, true);
      stage.words(name, room, { ...labels, on: stage.style.sheet });
    }

    for (const [index, [cell, room]] of cases.entries()) {
      const box = boxes[index]!;
      const fill = stage.tint(index);

      drawPlaceholder(stage, index, cells.length, rectangle(box, stage.style.corner));
      stage.reveal(index, cells.length, box, () => {
        stage.surface(box, fill);
        stage.words(cell, room, { ...type, on: fill });
        circledByDot(stage, index, cells.length, box);
      });
    }
  }
});
