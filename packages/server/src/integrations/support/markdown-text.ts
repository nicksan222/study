/** Writes content that never was Markdown in the subset that Study's text decoder reads. */
import type { IntegrationInput } from '../entities/integration-plan.entity.ts';
import type { ReadNote } from './note-plan.ts';

export function markdownTable(rows: readonly (readonly string[])[]) {
  const width = Math.max(0, ...rows.map((row) => row.length));
  const lines = rows.map(
    (row) =>
      `| ${Array.from({ length: width }, (_, index) =>
        (row[index] ?? '').replaceAll('|', '/').replaceAll(/\s+/g, ' ').trim()
      ).join(' | ')} |`
  );

  lines.splice(1, 0, `|${' --- |'.repeat(width)}`);

  return lines.join('\n');
}

export function markdownLink(label: string, url: string) {
  const text = label.replaceAll(/[[\]\s]+/g, ' ').trim();
  const href = url
    .trim()
    .replaceAll(/[\s()]/g, (character) =>
      character === '(' ? '%28' : character === ')' ? '%29' : encodeURIComponent(character)
    );

  return `[${text || href}](${href})`;
}

export function checklistItem(text: string, checked: boolean) {
  return `- [${checked ? 'x' : ' '}] ${text.replaceAll(/\s*\n\s*/g, ' ').trim()}`;
}

export function hashtags(names: readonly string[]) {
  return names.map((name) => `#${name.trim().replaceAll(/\s+/g, '-')}`).join(' ');
}

export function paragraphs(parts: readonly string[]) {
  return parts.filter((part) => part.trim()).join('\n\n');
}

/** A note whose app does not store it as Markdown still publishes a readable original. */
export function writtenFile(note: ReadNote): IntegrationInput['files'][number] {
  return { path: note.key, content: new TextEncoder().encode(note.text).toBase64() };
}
