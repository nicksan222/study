import { z } from 'zod';

import { columns, inset, oval, rectangle, rows, split } from '../../drawing/support/outline.ts';
import type { Box } from '../../drawing/support/outline.ts';
import type { Stage } from '../../drawing/support/stage.ts';
import { shown } from '../../support/shown-text.shared.ts';
import { defineScene, spokenList, symbol, title } from './define-scene.ts';

/** A tick for what holds, a cross for what does not. */
function mark(stage: Stage, good: boolean, { x, y }: Box, progress: number): void {
  const colour = good ? '#1f9d57' : '#d5281b';

  stage.shape(oval(x, y, 44), { fill: '#ffffff', solid: true });

  if (good) {
    stage.line(
      [
        { x: x - 20, y },
        { x: x - 5, y: y + 17 },
        { x: x + 22, y: y - 18 }
      ],
      progress,
      colour,
      11
    );

    return;
  }

  stage.line(
    [
      { x: x - 17, y: y - 17 },
      { x: x + 17, y: y + 17 }
    ],
    progress * 2,
    colour,
    11
  );
  stage.line(
    [
      { x: x + 17, y: y - 17 },
      { x: x - 17, y: y + 17 }
    ],
    progress * 2 - 1,
    colour,
    11
  );
}

export const organising = {
  key_points: defineScene({
    use: 'to list things that belong together in no particular order, however many there are.',
    fields: {
      title,
      points: spokenList({ text: shown(60, 'The point.'), symbol }, 'The points.')
    },
    list: { field: 'points', most: 4 },
    draw(stage: Stage, { title: heading, points }) {
      const places = rows(stage.title(heading, 200), points.length, 22, 200);

      for (const [index, { text, symbol: drawing }] of points.entries()) {
        const box = places[index]!;
        const fill = stage.tint(stage.moment.first + index);
        const [side, rest] = split(box, 0.25, 26, 'across');

        stage.reveal(index, points.length, box, () => {
          stage.shape(
            rectangle({ ...side, height: Math.min(side.height, 150) }, stage.style.corner),
            { fill, solid: true }
          );

          const drawn = stage.symbol(
            drawing,
            { ...side, size: 112 },
            { line: stage.on(fill), shade: stage.style.sheet }
          );

          if (!drawn) stage.shape(oval(side.x, side.y, 22), { fill: stage.on(fill), solid: true });

          stage.words(text, rest, { size: 50, align: 'left' });
        });
      }
    }
  }),

  checklist: defineScene({
    use: 'to say what to do and what to avoid, or which statements are true.',
    fields: {
      title,
      items: spokenList(
        {
          text: shown(60, 'The entry.'),
          good: z.boolean().describe('True for a tick, false for a cross.')
        },
        'The entries.'
      )
    },
    list: { field: 'items', most: 5 },
    draw(stage: Stage, { title: heading, items }) {
      const room = stage.title(heading, 190);
      const places = rows(inset(room, 26), items.length, 0, 170);
      const last = places.at(-1)!;
      const top = places[0]!.y - places[0]!.height / 2;
      const bottom = last.y + last.height / 2;

      stage.surface({ ...room, y: (top + bottom) / 2, height: bottom - top });

      for (const [index, { text, good }] of items.entries()) {
        const [side, rest] = split(places[index]!, 0.17, 18, 'across');

        stage.reveal(index, items.length, places[index]!, () => {
          mark(stage, good, side, stage.progress(index, items.length, 0.5));
          stage.words(text, inset(rest, 6, 12), { size: 46, align: 'left', on: stage.style.sheet });
        });
      }
    }
  }),

  groups: defineScene({
    use: 'to sort things into kinds.',
    fields: {
      title,
      groups: spokenList(
        {
          name: shown(24, 'The kind.'),
          members: z.array(shown(24, 'Something of that kind.')).min(1).max(4)
        },
        'The kinds.'
      )
    },
    list: { field: 'groups', most: 3 },
    draw(stage: Stage, { title: heading, groups }) {
      const places = rows(stage.title(heading, 170), groups.length, 26, 300);

      for (const [index, { name, members }] of groups.entries()) {
        const box = places[index]!;
        const fill = stage.tint(stage.moment.first + index);
        const [head, body] = split(box, 0.34, 0);
        const lines = Math.ceil(members.length / 2);

        stage.reveal(index, groups.length, box, () => {
          stage.surface(box);
          stage.surface(head, fill, true);
          stage.words(name, inset(head, 24, 8), {
            size: 52,
            align: 'left',
            on: fill,
            family: stage.style.display.family
          });

          for (const [place, member] of members.entries()) {
            const line = rows(inset(body, 24, 8), lines, 6)[Math.floor(place / 2)]!;
            const cell = members.length === 1 ? line : columns(line, 2, 18)[place % 2]!;

            stage.words(member, cell, { size: 40, align: 'left', on: stage.style.sheet });
          }
        });
      }
    }
  }),

  tree: defineScene({
    use: 'to show how one thing divides into kinds, and those into others.',
    fields: {
      root: shown(28, 'What is divided.'),
      branches: spokenList(
        {
          name: shown(22, 'A kind.'),
          children: z.array(shown(22, 'What that kind divides into.')).max(3)
        },
        'The kinds.'
      )
    },
    list: { field: 'branches', most: 3 },
    draw(stage: Stage, { root, branches }) {
      const trunk = 50;
      const head = { x: 360, y: 185, width: 616, height: 150 };
      const places = rows({ x: 387, y: 680, width: 614, height: 740 }, branches.length, 26, 260);

      for (const [index, { name, children }] of branches.entries()) {
        const box = places[index]!;
        const [parent, rest] = split(box, children.length ? 0.5 : 1, 30, 'across');
        const grown = stage.progress(index, branches.length, 0.5);
        const from = index ? places[index - 1]!.y : head.y + 70;
        const edge = parent.x - parent.width / 2;

        stage.line(
          [
            { x: trunk, y: from },
            { x: trunk, y: box.y },
            { x: edge, y: box.y }
          ],
          grown,
          stage.ground.accent,
          8
        );
        stage.reveal(index, branches.length, box, () => {
          const leaves = rows(rest, Math.max(1, children.length), 10, 90);

          for (const [leaf, child] of children.entries()) {
            const at = leaves[leaf]!;
            const start = parent.x + parent.width / 2;

            stage.line(
              [
                { x: start, y: box.y },
                { x: at.x - at.width / 2 - 8, y: at.y }
              ],
              1,
              stage.ground.accent,
              5
            );
            stage.words(child, at, { size: 42, align: 'left' });
          }

          const label = { ...parent, height: Math.min(140, parent.height) };

          stage.surface(label, stage.tint(index + 1));
          stage.words(name, inset(label, 6, 10), {
            size: 46,
            align: 'center',
            on: stage.tint(index + 1)
          });
        });
      }

      stage.surface(head, stage.tint(0), true);
      stage.display(root, inset(head, 24, 12), { size: 84, align: 'center', on: stage.tint(0) });
    }
  }),

  timeline: defineScene({
    use: 'to put dated events in order, however many there are.',
    fields: {
      title,
      events: spokenList(
        { when: shown(14, 'The date or time.'), what: shown(60, 'What happened.') },
        'The events, earliest first.'
      )
    },
    list: { field: 'events', most: 4 },
    draw(stage: Stage, { title: heading, events }) {
      const room = stage.title(heading, 170);
      const places = rows(room, events.length, 14, 215);
      const { first, total } = stage.moment;
      const line = 84;
      const [top, bottom] = [places[0]!.y, places.at(-1)!.y];

      stage.line(
        [
          { x: line, y: first ? top - 90 : top },
          { x: line, y: first + events.length < total ? 1075 : bottom }
        ],
        stage.progress(0, 1, 1.4),
        stage.ground.ink,
        8
      );

      for (const [index, { when, what }] of events.entries()) {
        const box = { ...places[index]!, x: 405, width: 530 };
        const [date, event] = split(box, 0.42, 4);

        stage.reveal(index, events.length, { ...box, x: line }, () => {
          stage.shape(oval(line, date.y, 26), {
            fill: stage.tint(stage.current(index, events.length) ? 1 : 0),
            solid: true
          });
          stage.words(when, date, { size: 68, align: 'left', family: stage.style.display.family });
          stage.words(what, event, { size: 44, align: 'left', sits: 'top' });
        });
      }
    }
  }),

  vocabulary: defineScene({
    use: 'to learn words with their meanings or translations, however many there are.',
    fields: {
      title,
      words: spokenList(
        { word: shown(24, 'The word.'), meaning: shown(50, 'Its meaning or translation.') },
        'The words.'
      )
    },
    list: { field: 'words', most: 4 },
    draw(stage: Stage, { title: heading, words }) {
      const places = rows(stage.title(heading, 160), words.length, 24, 215);

      for (const [index, { word, meaning }] of words.entries()) {
        const box = places[index]!;
        const left = (stage.moment.first + index) % 2 === 0;
        const card = { ...box, x: box.x + (left ? -26 : 26), width: box.width - 52 };
        const [upper, lower] = split(inset(card, 32, 11), 0.51, 0);

        stage.reveal(index, words.length, card, () => {
          stage.canvas.save();
          stage.zoom(card, 1, left ? -1.6 : 1.6);
          stage.surface(card);
          stage.words(word, upper, {
            size: 62,
            align: 'left',
            on: stage.style.sheet,
            family: stage.style.display.family
          });
          stage.words(meaning, lower, { size: 40, align: 'left', on: stage.style.sheet });
          stage.canvas.restore();
        });
      }
    }
  }),

  matrix: defineScene({
    use: 'to cross two questions with two answers each, giving four cases.',
    fields: {
      columns: z.array(shown(18, 'A column heading.')).length(2),
      rows: z.array(shown(18, 'A row heading.')).length(2),
      cells: z
        .array(shown(45, 'What that case is.'))
        .length(4)
        .describe('The four cases, row by row.')
    },
    draw(stage: Stage, { columns: across, rows: down, cells }) {
      const heading = { size: 46, family: stage.style.display.family };
      const tops = columns({ x: 360, y: 130, width: 640, height: 90 }, 2, 16);
      const bands = rows({ x: 360, y: 620, width: 640, height: 850 }, 2, 24);

      for (const [index, name] of across.entries())
        stage.words(name, tops[index]!, { ...heading, align: 'center' });

      for (const [line, band] of bands.entries()) {
        const [label, cases] = split(band, 0.16, 6);

        stage.words(down[line]!, label, {
          ...heading,
          align: 'left',
          sits: 'bottom',
          colour: stage.ground.accent
        });

        for (const [column, box] of columns(cases, 2, 16).entries()) {
          const index = line * 2 + column;
          const fill = stage.tint([0, 1, 2, 0][index]!);

          stage.reveal(index, 4, box, () => {
            stage.surface(box, fill);
            stage.words(cells[index]!, inset(box, 7, 16), { size: 50, align: 'center', on: fill });
          });
        }
      }
    }
  }),

  code: defineScene({
    use: 'to show a short piece of code.',
    fields: {
      title,
      lines: z
        .array(z.string().max(34))
        .min(1)
        .max(12)
        .describe('The lines, indented with spaces, at most 34 characters each.'),
      highlight: z.number().int().min(1).max(12).optional().describe('The line being explained.')
    },
    draw(stage: Stage, { title: heading, lines, highlight }) {
      const room = stage.title(heading, 190);
      const size = Math.min(48, 584 / Math.max(...lines.map((line) => line.length * 0.6)));
      const step = Math.min(size * 2, (room.height - 90) / lines.length);
      const box = {
        x: 360,
        y: room.y - room.height / 2 + (lines.length * step + 90) / 2,
        width: 644,
        height: lines.length * step + 90
      };
      const top = box.y - box.height / 2 + 45 + step / 2;

      stage.surface(box);

      if (highlight && highlight <= lines.length)
        stage.shape(
          rectangle({ x: 360, y: top + (highlight - 1) * step, width: 616, height: step }, 8),
          { fill: stage.tint(1), solid: true }
        );

      for (const [index, line] of lines.entries()) {
        const indent = (line.length - line.trimStart().length) * size * 0.6;

        if (!line.trim()) continue;

        stage.reveal(index, lines.length, { x: 360, y: top, width: 1, height: 1 }, () =>
          stage.words(
            line.trim(),
            { x: 360 + indent / 2, y: top + index * step, width: 590 - indent, height: step },
            {
              family: 'Study Code',
              size,
              align: 'left',
              on: index + 1 === highlight ? stage.tint(1) : stage.style.sheet
            }
          )
        );
      }
    }
  })
};
