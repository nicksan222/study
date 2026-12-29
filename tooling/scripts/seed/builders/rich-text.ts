import { createBlock } from '@study/server/api';
import type { Inline } from '@study/server/api';

type ListItem = string | readonly [item: string, ...nested: string[]];

const inlinePattern =
  /\*\*(?<strong>.+?)\*\*|\*(?<emphasis>.+?)\*|`(?<code>.+?)`|\$(?<math>.+?)\$/g;

function inline(groups: Partial<Record<string, string>>): Inline {
  if (groups.math) return { type: 'math', text: groups.math };

  for (const mark of ['strong', 'emphasis', 'code'] as const) {
    const text = groups[mark];

    if (text) return { type: 'text', text, marks: [mark] };
  }

  throw new TypeError('Unknown inline markup');
}

/** Reads the page fixtures' shorthand: `**strong**`, `*emphasis*`, `` `code` `` and `$math$`. */
export function inlines(text: string): Inline[] {
  const result: Inline[] = [];
  let end = 0;

  for (const match of text.matchAll(inlinePattern)) {
    if (match.index > end)
      result.push({ type: 'text', text: text.slice(end, match.index), marks: [] });

    result.push(inline(match.groups ?? {}));
    end = match.index + match[0].length;
  }

  if (end < text.length) result.push({ type: 'text', text: text.slice(end), marks: [] });

  return result;
}

export const prose = (text: string) => createBlock({ type: 'paragraph', inlines: inlines(text) });

export const section = (text: string) =>
  createBlock({ type: 'heading', level: 2, inlines: inlines(text) });

export const subsection = (text: string) =>
  createBlock({ type: 'heading', level: 3, inlines: inlines(text) });

function list(ordered: boolean, items: readonly ListItem[]) {
  return createBlock({
    type: 'list_item',
    items: items.flatMap((item, index) => {
      const [text, ...nested] = typeof item === 'string' ? [item] : item;

      return [
        { depth: 0, ordered, start: ordered ? index + 1 : 1, inlines: inlines(text) },
        ...nested.map((child) => ({
          depth: 1,
          ordered: false,
          start: 1,
          inlines: inlines(child)
        }))
      ];
    })
  });
}

/** An item written as an array nests its remaining entries below the first. */
export const bullets = (...items: readonly ListItem[]) => list(false, items);

export const steps = (...items: readonly ListItem[]) => list(true, items);
