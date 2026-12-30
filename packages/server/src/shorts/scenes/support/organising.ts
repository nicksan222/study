import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { spell } from '../../drawing/support/motion.ts';
import { oval, rectangle } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { rippling } from './attention.ts';
import { LETTER, ROW, setCode } from './code-lines.ts';
import type { CodeRow } from './code-lines.ts';
import { defineScene, title } from './define-scene.ts';
import { groups, matrix, tree } from './organising-kinds.ts';
import { checklist, keyPoints, timeline, vocabulary } from './organising-lists.ts';
import { matching, widthOf } from './same-size.ts';
import type { Placement, Type } from './same-size.ts';

const MOST_LINES = 8;

/** The bar at the top of the window that code is shown in. */
const BAR = 58;

const code = defineScene({
  use: 'to show a short piece of code.',
  fields: {
    title,
    lines: z
      .array(
        z
          .string()
          .max(30)
          .regex(/^[^\n\r\t]*$/, 'Give each line its own entry, indented with spaces')
          .describe('One line, indented with two spaces per level.')
      )
      .min(1)
      .max(MOST_LINES)
      .describe('The lines of the code.'),
    highlight: z
      .number()
      .int()
      .min(1)
      .max(MOST_LINES)
      .optional()
      .describe('The number of the line being explained, counted from 1.')
  },
  check: {
    rule: 'The highlighted line is one of the lines given.',
    breaks: ({ lines, highlight }) => ((highlight ?? 0) > lines.length ? ['highlight'] : undefined)
  },
  draw(stage: Stage, { title: name, lines, highlight }) {
    const room = stage.title(name, 180);
    const width = 616;
    const inside = { width, height: room.height - BAR - 28 };
    const { size, lines: set } = setCode(lines, inside);
    const count = set.flat().length;
    // What the rows leave of the height goes between the lines, up to a comfortable distance.
    const gap = Math.min(
      size * 1.75,
      260 - size * ROW,
      (inside.height - count * size * ROW) / set.length
    );
    const height = BAR + 28 + count * size * ROW + gap * set.length;
    let top = room.y - height / 2 + BAR + 14;
    const placed = set.map((rowsOfLine) => {
      const box = { x: 360, y: 0, width, height: rowsOfLine.length * size * ROW + gap };
      const whole = { ...box, y: top + box.height / 2 };

      top += box.height;

      return {
        whole,
        written: codeRows(rowsOfLine, whole, size)
      };
    });
    const type = matching(
      stage,
      placed.flatMap(({ written }) => written.filter(([text]) => text)),
      { family: 'Study Code', size }
    );
    const typed = highlight ?? lines.findLastIndex((line) => line.trim()) + 1;

    codeWindow(stage, { x: 360, y: room.y, width: 648, height });

    for (const [index, { whole, written }] of placed.entries()) {
      const lit = index + 1 === highlight;
      const on = lit ? stage.tint(1) : stage.style.sheet;

      if (!lines[index]!.trim()) continue;

      stage.reveal(index, lines.length, whole, () => {
        if (lit) stage.shape(rectangle({ ...whole, width: 636 }, 8), { fill: on, solid: true });

        for (const [text, box] of written) stage.words(text, box, { ...type, align: 'left', on });

        if (index + 1 === typed) caret(stage, written.at(-1)!, type, stage.on(on));
      });
    }
  }
});

/** Where the rows of a line go, in the part of the window that is for the whole line. */
function codeRows(rows: readonly CodeRow[], line: Box, size: number): Placement[] {
  // A line in one row has all the height, for scripts so wide that they wrap in it.
  const height = rows.length === 1 ? line.height : size * ROW;
  const top = line.y - (height * rows.length) / 2;

  return rows.map(({ text, indent }, index) => {
    const left = indent * size * LETTER;

    return [
      text,
      {
        x: line.x + left / 2,
        y: top + (index + 0.5) * height,
        width: line.width - left,
        height
      }
    ];
  });
}

/** The blinking line after what was typed last. */
function caret(stage: Stage, [text, box]: Placement, type: Type, fill: string): void {
  const x = box.x - box.width / 2 + widthOf(stage, [text, box], type) + 8;

  apart(stage.canvas, () => {
    stage.canvas.globalAlpha *= stage.awake * spell(stage.moment.time, { every: 1.2, share: 0.65 });
    stage.canvas.fillStyle = fill;
    stage.canvas.fill(new Path2D(rectangle({ ...box, x, width: 5, height: type.size * 1.2 })));
  });
}

/** A window as code editors have, with three buttons in its bar. */
function codeWindow(stage: Stage, box: Box): void {
  const bar = box.y - box.height / 2 + BAR / 2 + 4;

  stage.surface(box, stage.style.sheet, true);

  for (const index of [0, 1, 2]) {
    const at = { x: box.x - box.width / 2 + 38 + index * 38, y: bar };

    rippling(stage, at, index * 0.25, 0.4, () =>
      stage.shape(oval(at.x, at.y, 11), { fill: stage.tint(index), width: 3, solid: true })
    );
  }
}

export const organising = {
  key_points: keyPoints,
  checklist,
  groups,
  tree,
  timeline,
  vocabulary,
  matrix,
  code
};
