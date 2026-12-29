import { text } from '@study/localization';

import { readingSeconds } from '../drawing/support/timeline.ts';
import type { ShortLanguage } from '../entities/short.entity.ts';
import { pagesOf, splitIntoParts } from '../scenes/support/pages.ts';
import type { NewShort } from '../shorts.repository.types.ts';
import type { ShortScript } from '../shorts.service.types.ts';

/** Splits a script into shorts of a comfortable length, each opening with its place in the series. */
export function partsOf({ title, scenes }: ShortScript, language: ShortLanguage): NewShort[] {
  const chapterOf = (part: number, parts: number) => ({
    scene: 'chapter' as const,
    say: text(language, 'ShortsChapter', { part, parts, title }),
    series: title,
    part,
    parts
  });
  const parts = splitIntoParts(pagesOf(scenes), readingSeconds, chapterOf);

  return parts.map((pages, index) => ({ title, part: index + 1, parts: parts.length, pages }));
}
