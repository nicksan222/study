import { contrast, SMALLEST_TEXT } from '../../src/shorts/drawing/support/canvas.ts';
import type { Box } from '../../src/shorts/drawing/support/outline.ts';
import type { Placed } from '../../src/shorts/drawing/support/stage.ts';

/** Where lettering may be: inside what phones show, and above the captions. */
const READABLE: Box = { x: 360, y: 560, width: 656, height: 1010 };

/** Large lettering is readable from this contrast on. */
const LOWEST_CONTRAST = 3;

/** What is wrong with a drawn scene, in words. An empty list is a scene that can be read. */
export function layoutProblems(placed: readonly Placed[]): string[] {
  return placed.flatMap((item, index) => {
    if (item.kind !== 'words' || !item.text?.trim()) return [];

    const name = `“${item.text.slice(0, 24)}”`;

    return [
      ...unreadable(item).map((problem) => `${name} ${problem}`),
      ...placed.flatMap((other, at) => {
        const problem = at === index ? undefined : collision(item, other, at > index);

        return problem ? [`${name} ${problem}`] : [];
      })
    ];
  });
}

function unreadable({ box, size = 0, colour, behind, opacity }: Placed): string[] {
  return [
    size < SMALLEST_TEXT && `is only ${size} tall`,
    !contains(READABLE, box, 2) && `leaves the frame at ${describe(box)}`,
    colour &&
      behind &&
      contrast(blend(colour, behind, opacity), behind) < LOWEST_CONTRAST &&
      `is hard to tell from ${behind}`
  ].filter((problem) => typeof problem === 'string');
}

function collision(words: Placed, other: Placed, later: boolean): string | undefined {
  // Line height leaves air around letters, and drawings are rounder than their boxes.
  const letters = shrunk(words.box, 6);

  switch (other.kind) {
    case 'words':
      return later && other.text?.trim() && touches(letters, shrunk(other.box, 6))
        ? `runs into “${other.text.slice(0, 24)}”`
        : undefined;
    case 'surface':
      if (!touches(letters, shrunk(other.box, 6))) return undefined;

      if (later) return 'is covered by a surface';

      return contains(other.box, words.box, 4) ? undefined : 'crosses the edge of its surface';
    default:
      return touches(letters, shrunk(other.box, other.box.width * 0.06))
        ? `runs into a ${other.kind}`
        : undefined;
  }
}

const shrunk = (box: Box, by: number): Box => ({
  ...box,
  width: box.width - by * 2,
  height: box.height - by * 2
});

const touches = (one: Box, other: Box) =>
  Math.abs(one.x - other.x) * 2 < one.width + other.width &&
  Math.abs(one.y - other.y) * 2 < one.height + other.height;

const contains = (outer: Box, inner: Box, slack: number) =>
  Math.abs(outer.x - inner.x) * 2 <= outer.width - inner.width + slack * 2 &&
  Math.abs(outer.y - inner.y) * 2 <= outer.height - inner.height + slack * 2;

const describe = ({ x, y, width, height }: Box) =>
  [x - width / 2, y - height / 2, x + width / 2, y + height / 2].map(Math.round).join(', ');

/** The colour that `colour` makes on `behind` when it is only partly opaque. */
const blend = (colour: string, behind: string, opacity: number) =>
  `#${[1, 3, 5]
    .map((from) => {
      const [top, bottom] = [colour, behind].map((hex) =>
        Number.parseInt(hex.slice(from, from + 2), 16)
      ) as [number, number];

      return Math.round(bottom + (top - bottom) * opacity)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
