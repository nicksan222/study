import type { Scene } from './scenes.ts';
import { presetOf } from './scenes.ts';

type Entry = Record<string, unknown> & { readonly say?: string };

/** One scene as it appears: all of it, or the entries of its list that fit on screen at once. */
export interface Page {
  readonly scene: Scene;
  /** The lines spoken over it, in order. */
  readonly lines: readonly string[];
  /** How many of the lines come before the first entry of the list. */
  readonly opening: number;
  /** The place of its first entry in the whole list, and the length of that list. */
  readonly first: number;
  readonly total: number;
}

/** Spreads the scenes over pages, so a list of any length stays readable. */
export function pagesOf(scenes: readonly Scene[]): Page[] {
  return scenes.flatMap(pagesOfScene);
}

function pagesOfScene(scene: Scene): Page[] {
  const { list } = presetOf(scene);
  const fields: Readonly<Record<string, unknown>> = scene;

  if (!list) return [{ scene, lines: [scene.say], opening: 1, first: 0, total: 0 }];

  const entries = fields[list.field] as readonly Entry[];
  let first = 0;

  return evenly(entries, Math.ceil(entries.length / list.most)).map((shown) => {
    const page: Page = {
      scene: { ...scene, [list.field]: shown },
      lines: [...(first ? [] : [scene.say]), ...shown.map(lineOf)],
      opening: first ? 0 : 1,
      first,
      total: entries.length
    };

    first += shown.length;

    return page;
  });
}

/** Cuts a list into groups whose sizes differ by one at most, so none is left with a lone entry. */
function evenly<Item>(items: readonly Item[], groups: number): Item[][] {
  return Array.from({ length: groups }, (_, group) =>
    items.slice(
      Math.round((group * items.length) / groups),
      Math.round(((group + 1) * items.length) / groups)
    )
  );
}

/** What the narrator says for an entry: its own line, or else the words it shows. */
function lineOf({ say, ...entry }: Entry): string {
  if (say) return say;

  return Object.entries(entry)
    .filter(([field]) => field !== 'symbol')
    .flatMap(([, value]) => value)
    .filter((value) => typeof value === 'string')
    .map((text) => (/[.!?:]$/.test(text) ? text : `${text}.`))
    .join(' ');
}

/** How a part of a series after the first introduces itself. */
type ChapterOf = (part: number, parts: number) => Extract<Scene, { scene: 'chapter' }>;

/**
 * Divides pages into shorts of similar length that last about `longest` seconds at most. A short
 * only ever ends between two pages, and every one after the first opens with its chapter.
 */
export function splitIntoParts(
  pages: readonly Page[],
  seconds: (page: Page) => number,
  chapterOf: ChapterOf,
  longest = 45
): Page[][] {
  const lengths = pages.map(seconds);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const count = Math.ceil(total / longest);
  const parts = new Map<number, Page[]>();
  let passed = 0;

  for (const [index, page] of pages.entries()) {
    const length = lengths[index]!;
    const part = Math.floor(((passed + length / 2) / total) * count);

    parts.set(part, [...(parts.get(part) ?? []), page]);
    passed += length;
  }

  return [...parts.values()].map((part, index, { length }) =>
    index ? [...pagesOf([chapterOf(index + 1, length)]), ...part] : part
  );
}
