import { z } from 'zod';

import { apart } from '../../drawing/support/canvas.ts';
import type { Box } from '../../drawing/support/layout.ts';
import { spell } from '../../drawing/support/motion.ts';
import { oval, rectangle } from '../../drawing/support/outline.ts';
import { AREA } from '../../drawing/support/stage.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { atMost } from '../../support/shown-text.shared.ts';
import { rippling } from './attention.ts';
import { leftOf, withoutLeft } from './box-parts.ts';
import { LETTER_WIDTH, ROW_HEIGHT, typesetCode } from './code-lines.ts';
import type { CodeRow } from './code-lines.ts';
import { defineScene, title } from './define-scene.ts';
import { WIDE_SHEET_WIDTH } from './room.ts';
import { matching, widthOf } from './same-size.ts';
import type { Placement, Type } from './same-size.ts';

const MOST_LINES = 8;

/** The bar at the top of the window that code is shown in. */
const BAR = 58;

/** What stays empty between the bar and the first line, and again below the last one. */
const MARGIN = 14;

/** How much of the height a line takes up at most, with the space around it. */
const TALLEST_LINE = 260;

/** Indented with spaces, and without what cannot be seen at the end of the line. */
const withoutTabs = (line: string) =>
  line.trimEnd().replace(/^\s+/u, (indent) => indent.replaceAll('\t', '  '));

export const code = defineScene({
  use: 'to show a short piece of code.',
  fields: {
    title,
    lines: z
      .array(
        z
          .string()
          .max(30, atMost(30))
          .regex(/^[^\n\r\t]*$/, 'Give each line its own entry, indented with spaces.')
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
  mend: ({ lines, highlight }) => {
    const { data: written } = z.array(z.string()).safeParse(lines);

    if (!written) return {};

    const isLine =
      Number.isInteger(highlight) && Number(highlight) >= 1 && Number(highlight) <= written.length;

    return { lines: written.map(withoutTabs), highlight: isLine ? highlight : undefined };
  },
  check: {
    rule: 'The highlighted line is one of the lines given.',
    breaks: ({ lines, highlight }) => ((highlight ?? 0) > lines.length ? ['highlight'] : undefined)
  },
  draw(stage: Stage, { title: titleText, lines, highlight }) {
    const { size, codeWindow, placed } = placeCode(lines, stage.title(titleText, 180));
    const written = placed.flatMap(({ rows }) => rows.filter(([text]) => text));
    const type = matching(stage, written, { family: 'Study Code', size });
    const lastWritten = lines.findLastIndex((line) => line.trim()) + 1;
    const lineWithCaret = highlight ?? lastWritten;

    drawWindow(stage, codeWindow);

    for (const [index, { place, rows }] of placed.entries()) {
      const number = index + 1;
      const lit = number === highlight;
      const fill = lit ? stage.tint(1) : stage.style.sheet;

      if (!lines[index]!.trim()) continue;

      stage.reveal(index, lines.length, place, () => {
        if (lit)
          stage.shape(rectangle({ ...place, width: AREA.width + 20 }, 8), { fill, solid: true });

        for (const [text, box] of rows)
          stage.words(text, box, { ...type, align: 'left', on: fill });

        if (number === lineWithCaret) drawCaret(stage, rows.at(-1)!, type, stage.on(fill));
      });
    }
  }
});

/** Makes the letters as large as the room allows, and the window only as tall as they need. */
function placeCode(lines: readonly string[], room: Box) {
  const inside = { width: AREA.width, height: room.height - BAR - 2 * MARGIN };
  const { size, lines: broken } = typesetCode(lines, inside);
  const rowHeight = size * ROW_HEIGHT;
  const heightOfRows = broken.flat().length * rowHeight;
  // What the rows leave of the height goes between the lines, up to a comfortable distance.
  const gap = Math.min(
    size * 1.75,
    TALLEST_LINE - rowHeight,
    (inside.height - heightOfRows) / broken.length
  );
  const height = BAR + 2 * MARGIN + heightOfRows + gap * broken.length;
  const codeWindow = { ...AREA, y: room.y, width: WIDE_SHEET_WIDTH, height };
  let top = room.y - height / 2 + BAR + MARGIN;

  const placed = broken.map((rows) => {
    const lineHeight = rows.length * rowHeight + gap;
    const place = { ...AREA, y: top + lineHeight / 2, height: lineHeight };

    top += lineHeight;

    return { place, rows: placeRows(rows, place, size) };
  });

  return { size, codeWindow, placed };
}

/** Where the rows of a line go, in the part of the window that is for the whole line. */
function placeRows(rows: readonly CodeRow[], line: Box, size: number): Placement[] {
  // A line in one row has all the height, for scripts so wide that they wrap in it.
  const height = rows.length === 1 ? line.height : size * ROW_HEIGHT;
  const top = line.y - (height * rows.length) / 2;

  return rows.map(({ text, indent }, index) => {
    const row = { ...line, y: top + (index + 0.5) * height, height };

    return [text, withoutLeft(row, indent * size * LETTER_WIDTH)];
  });
}

/** The blinking line after what was typed last. */
function drawCaret(stage: Stage, typed: Placement, type: Type, colour: string): void {
  const [, row] = typed;
  const caret = {
    x: leftOf(row).x + widthOf(stage, typed, type) + 8,
    y: row.y,
    width: 5,
    height: type.size * 1.2
  };

  apart(stage.canvas, () => {
    stage.canvas.globalAlpha *= stage.awake * spell(stage.moment.time, { every: 1.2, share: 0.65 });
    stage.canvas.fillStyle = colour;
    stage.canvas.fill(new Path2D(rectangle(caret)));
  });
}

/** A window as code editors have, with three buttons in its bar. */
function drawWindow(stage: Stage, box: Box): void {
  const spacing = 38;
  const middleOfBar = box.y - box.height / 2 + BAR / 2 + 4;

  stage.surface(box, stage.style.sheet, true);

  for (const index of [0, 1, 2]) {
    const button = { x: leftOf(box).x + spacing + index * spacing, y: middleOfBar };

    rippling(stage, button, index * 0.25, 0.4, () =>
      stage.shape(oval(button.x, button.y, 11), { fill: stage.tint(index), width: 3, solid: true })
    );
  }
}
