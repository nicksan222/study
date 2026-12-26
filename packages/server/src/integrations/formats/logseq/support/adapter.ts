/** A Logseq graph folder: Markdown outlines under `pages` and `journals`. */
import type { IntegrationAdapter } from '../../../integration-provider.types.ts';
import {
  fileStem,
  markdownNote,
  markdownPlan,
  visibleFiles
} from '../../../support/markdown-notes.ts';
import { noteTitle } from '../../../support/note-plan.ts';
import type { ReadNote } from '../../../support/note-plan.ts';

function ordinal(day: number) {
  const suffix = day > 3 && day < 21 ? 'th' : (['th', 'st', 'nd', 'rd'][day % 10] ?? 'th');

  return `${day}${suffix}`;
}

/** Logseq stores journals by date but names and links them in its own English format. */
function journalName(path: string) {
  const [, year, month, day] = /(?:^|\/)(\d{4})[_-](\d{2})[_-](\d{2})\.md$/.exec(path) ?? [];

  if (!year || !month || !day) return null;

  const name = new Date(`${year}-${month}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    timeZone: 'UTC'
  });

  return `${name} ${ordinal(Number(day))}, ${year}`;
}

function pageName(path: string) {
  const name = fileStem(path).replaceAll('___', '/');

  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

const hiddenProperty = /^[ \t]*(?:title|id|collapsed)::(?: |$)/;

/** Writes what Logseq draws from its own markers as Markdown, leaving code blocks untouched. */
function readableOutline(text: string) {
  let fenced = false;

  return text
    .split('\n')
    .flatMap((line) => {
      if (/^[ \t]*(?:- )?```/.test(line)) fenced = !fenced;

      if (fenced) return [line];

      if (hiddenProperty.test(line)) return [];

      return [
        line
          .replace(/^([ \t]*- )DONE /, '$1[x] ')
          .replace(/^([ \t]*- )(?:TODO|DOING|LATER|NOW|WAITING) /, '$1[ ] ')
          .replace(/^([ \t]*)([^\s:`]+):: (?=\S)/, '$1**$2:** ')
      ];
    })
    .join('\n')
    .trim();
}

function page(file: Parameters<typeof markdownNote>[0]): ReadNote {
  const note = markdownNote(file);
  const declared = /^title:: *(.+)$/m.exec(note.text)?.[1];

  return {
    ...note,
    title: noteTitle(declared ?? journalName(file.path) ?? pageName(file.path)),
    text: readableOutline(note.text)
  };
}

export const logseqProvider: IntegrationAdapter = {
  id: 'logseq',
  capabilities: {
    import: {
      source: { kind: 'folder' },
      plan: (input) =>
        markdownPlan(
          visibleFiles(input).filter((file) => !file.path.startsWith('logseq/')),
          {
            read: (file) => (/\.md$/i.test(file.path) ? page(file) : null),
            aliases: (note) => [note.title, pageName(note.key)],
            // Linking to a page before writing it is how Logseq is meant to be used.
            reportMissingLinks: false
          }
        )
    }
  }
};
