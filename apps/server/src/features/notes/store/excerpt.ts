/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Derives a plain-text preview line from a note's Markdown.                          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Skips headings, tables, rules, images and fenced code.                                 │
 * │ - Strips list markers and inline emphasis, links and code spans.                         │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Pure text projection used by the note summary store; it never reads the database.        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

const fence = /^(```|~~~)/;

const structural = /^(#{1,6}\s|\||-{3,}$|\*{3,}$|_{3,}$|!\[)/;

const marker = /^(?:>\s*)*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)?/;

const inline: readonly (readonly [RegExp, string])[] = [
  [/!\[([^\]]*)\]\([^)]*\)/g, '$1'],
  [/\[([^\]]*)\]\([^)]*\)/g, '$1'],
  [/`([^`]*)`/g, '$1'],
  [/(\*\*|__)(.+?)\1/g, '$2'],
  [/(\*|_)(.+?)\1/g, '$2'],
  [/~~(.+?)~~/g, '$1']
];

/** The first line of prose in a note's Markdown, for previews beside its title. */
export function noteExcerpt(markdown: string) {
  let fenced = false;

  for (const raw of markdown.split('\n')) {
    const line = raw.trim();

    if (fence.test(line)) fenced = !fenced;

    if (fenced || !line || fence.test(line) || structural.test(line)) continue;

    const text = inline
      .reduce(
        (value, [pattern, replacement]) => value.replace(pattern, replacement),
        line.replace(marker, '')
      )
      .replace(/\s+/g, ' ')
      .trim();

    if (text) return text.slice(0, 160);
  }

  return null;
}
