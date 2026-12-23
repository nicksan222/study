const fence = /^(```|~~~)/;

const structural = /^(#{1,6}\s|\||-{3,}$|\*{3,}$|_{3,}$|!\[)/;

const marker = /^(?:>\s*)*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)?/;

const escaped = /\\([!-/:-@[-`{-~])/g;

const tag = /<\/?(?:br|u|s|b|i|em|strong|del|ins|sub|sup|mark|kbd|p|span)(?:\s[^<>]*)?\/?>/gi;

const entity = /&(?:#(\d{1,6})|(nbsp|amp|lt|gt|quot));/g;

const named: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"' };

const inline: readonly (readonly [RegExp, string])[] = [
  [/!\[([^\]]*)\]\([^)]*\)/g, '$1'],
  [/\[([^\]]*)\]\([^)]*\)/g, '$1'],
  [/`([^`]*)`/g, '$1'],
  [/(\*\*|__)(.+?)\1/g, '$2'],
  [/(\*|_)(.+?)\1/g, '$2'],
  [/~~(.+?)~~/g, '$1']
];

/** The first line of prose in a note's Markdown, for previews beside its title. */
export function noteExcerpt(markdown: string): string | null {
  let fenced = false;

  for (const raw of markdown.split('\n')) {
    const line = raw.trim();

    if (fence.test(line)) fenced = !fenced;

    if (fenced || !line || fence.test(line) || structural.test(line)) continue;

    const text = inline
      .reduce(
        (value, [pattern, replacement]) => value.replace(pattern, replacement),
        line
          .replace(marker, '')
          // An escaped character is text, so it waits as an entity until the marks are gone.
          .replace(escaped, (_, character: string) => `&#${character.charCodeAt(0)};`)
          .replace(tag, (match) => (/^<br/i.test(match) ? ' ' : ''))
      )
      .replace(entity, (_, code: string | undefined, name: string) =>
        code ? String.fromCodePoint(Number(code)) : (named[name] ?? '')
      )
      .replace(/\s+/g, ' ')
      .trim();

    if (text) return text.slice(0, 160);
  }

  return null;
}
