import { text } from '@study/localization';

import { readingSeconds } from '../drawing/support/timeline.ts';
import type { ShortLanguage } from '../entities/short.entity.ts';
import { pagesOf, splitIntoParts } from '../scenes/support/pages.ts';
import type { NewShort } from '../shorts.repository.types.ts';
import type { ShortScript, ShortScripts } from '../shorts.service.types.ts';

/** How many shorts one request may become, since they are drawn one at a time. */
export const MOST_PARTS = 30;

/** Splits a script into shorts of a comfortable length, each opening with its place in the series. */
export function partsOf({ title, scenes }: ShortScript, language: ShortLanguage): NewShort[] {
  const chapterOf = (part: number, parts: number) => ({
    scene: 'chapter' as const,
    say: text(language, 'ShortsChapter', { part, parts, title }),
    series: title,
    part,
    parts
  });
  const parts = splitIntoParts(pagesOf(scenes, language), readingSeconds, chapterOf);

  return parts.map((pages, index) => ({ title, part: index + 1, parts: parts.length, pages }));
}

/**
 * The shorts of a request: every script of it, or as many whole ones from the start as may be
 * drawn. The last short then says how many are missing after it.
 */
export function partsWithinLimit({ scripts, language }: ShortScripts): NewShort[] {
  const written = scripts.map((script) => partsOf(script, language));
  const all = written.flat();
  let kept = 0;

  for (const { length } of written) {
    if (kept > 0 && kept + length > MOST_PARTS) break;

    kept += length;
  }

  return all
    .slice(0, kept)
    .map((part, index) => (index === kept - 1 ? { ...part, leftOut: all.length - kept } : part));
}
