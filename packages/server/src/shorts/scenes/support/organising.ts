import { z } from 'zod';

import { oval, rectangle } from '../../drawing/support/outline.ts';
import type { Box } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { defineScene, title } from './define-scene.ts';
import { groups, matrix, tree } from './organising-kinds.ts';
import { checklist, keyPoints, timeline, vocabulary } from './organising-lists.ts';
import { matching } from './same-size.ts';

/** How wide a letter of the code lettering is, next to its height. */
const LETTER = 0.605;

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
    const longest = Math.max(1, ...lines.map((line) => line.trimEnd().length));
    const wanted = Math.min(120, width / (longest * LETTER));
    const step = Math.min(wanted * 3.1, 260, (room.height - BAR - 28) / lines.length);
    const height = BAR + 28 + step * lines.length;
    const first = room.y - height / 2 + BAR + 14 + step / 2;
    const placed = lines.map((line, index) => {
      const indent = (line.length - line.trimStart().length) * wanted * LETTER;

      return [
        line.trim(),
        { x: 360 + indent / 2, y: first + index * step, width: width - indent, height: step }
      ] as const;
    });
    const type = matching(
      stage,
      placed.filter(([line]) => line),
      { family: 'Study Code', size: wanted }
    );

    codeWindow(stage, { x: 360, y: room.y, width: 648, height });

    for (const [index, [line, box]] of placed.entries()) {
      const lit = index + 1 === highlight;

      if (!line) continue;

      stage.reveal(index, lines.length, { ...box, x: 360 }, () => {
        if (lit)
          stage.shape(rectangle({ ...box, x: 360, width: 636 }, 8), {
            fill: stage.tint(1),
            solid: true
          });

        stage.words(line, box, {
          ...type,
          align: 'left',
          on: lit ? stage.tint(1) : stage.style.sheet
        });
      });
    }
  }
});

/** A window as code editors have, with three buttons in its bar. */
function codeWindow(stage: Stage, box: Box): void {
  const bar = box.y - box.height / 2 + BAR / 2 + 4;

  stage.surface(box, stage.style.sheet, true);

  for (const index of [0, 1, 2])
    stage.shape(oval(box.x - box.width / 2 + 38 + index * 38, bar, 11), {
      fill: stage.tint(index),
      width: 3,
      solid: true
    });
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
