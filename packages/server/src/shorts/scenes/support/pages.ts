import type { ShortLanguage } from '../../entities/short.entity.ts';
import type { Scene } from './scenes.ts';
import { presetOf } from './scenes.ts';

/** As many letters as fit in a part, spoken, next to its chapter: a little over half a minute. */
const MOST_LETTERS = 480;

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
export function pagesOf(scenes: readonly Scene[], language: ShortLanguage = 'english'): Page[] {
  return scenes.flatMap((scene) => pagesOfScene(scene, language));
}

function pagesOfScene(scene: Scene, language: ShortLanguage): Page[] {
  const { list } = presetOf(scene);
  const fields: Readonly<Record<string, unknown>> = scene;

  if (!list) return [{ scene, lines: [scene.say], opening: 1, first: 0, total: 0 }];

  const entries = fields[list.field] as readonly Entry[];
  const lines = entries.map((entry) => entry.say ?? sentences(list.read(entry, language)));
  let first = 0;

  return groupsOf(scene.say, lines, list).map((spoken) => {
    const page: Page = {
      scene: { ...scene, [list.field]: entries.slice(first, first + spoken.length) },
      lines: first ? spoken : [scene.say, ...spoken],
      opening: first ? 0 : 1,
      first,
      total: entries.length
    };

    first += spoken.length;

    return page;
  });
}

/** The lines of each page: as many as it has room for, and fewer when they take long to say. */
function groupsOf(
  opening: string,
  lines: readonly string[],
  { most, whole }: { readonly most: number; readonly whole?: true }
): string[][] {
  if (whole) return [[...lines]];

  for (let count = Math.ceil(lines.length / most); count < lines.length; count++) {
    const groups = evenly(lines, count);
    // The line that opens the scene is spoken on its first page.
    const spoken = groups.map((group, index) => (index === 0 ? [opening, ...group] : group));

    if (spoken.every((texts) => texts.join('').length <= MOST_LETTERS)) return groups;
  }

  return lines.map((line) => [line]);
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

/** Texts read one after another, each with a pause after it. */
const sentences = (texts: readonly (string | undefined)[]) =>
  texts
    .filter((text) => text !== undefined)
    .map((text) => (/[.!?:…。！？]$/.test(text) ? text : `${text}.`))
    .join(' ');

/** How a part of a series after the first introduces itself. */
type ChapterOf = (part: number, parts: number) => Extract<Scene, { scene: 'chapter' }>;

/** The seconds a short may last. */
const LONGEST_PART = 45;

/**
 * Divides pages into shorts of similar length that last `LONGEST_PART` at most, unless a single
 * page takes longer. A short only ever ends between two pages, and every one after the first opens
 * with its chapter.
 */
export function splitIntoParts(
  pages: readonly Page[],
  seconds: (page: Page) => number,
  chapterOf: ChapterOf
): Page[][] {
  const total = lengthOf(pages, seconds);

  for (let count = Math.ceil(total / LONGEST_PART); count < pages.length; count++) {
    const parts = withChapters(similarParts(pages, seconds, count), chapterOf);

    if (parts.every((part) => lengthOf(part, seconds) <= LONGEST_PART)) return parts;
  }

  return withChapters(
    pages.map((page) => [page]),
    chapterOf
  );
}

const lengthOf = (pages: readonly Page[], seconds: (page: Page) => number) =>
  pages.reduce((sum, page) => sum + seconds(page), 0);

/** Shares pages out over `count` stretches of equal length, each page going where its middle is. */
function similarParts(
  pages: readonly Page[],
  seconds: (page: Page) => number,
  count: number
): Page[][] {
  const total = lengthOf(pages, seconds);
  const parts = new Map<number, Page[]>();
  let passed = 0;

  for (const page of pages) {
    const length = seconds(page);
    const part = Math.floor(((passed + length / 2) / total) * count);

    parts.set(part, [...(parts.get(part) ?? []), page]);
    passed += length;
  }

  return [...parts.values()];
}

const withChapters = (parts: readonly Page[][], chapterOf: ChapterOf): Page[][] =>
  parts.map((part, index) =>
    index ? [...pagesOf([chapterOf(index + 1, parts.length)]), ...part] : part
  );
