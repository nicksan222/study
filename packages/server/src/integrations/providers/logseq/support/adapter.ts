/** A Logseq graph folder: Markdown outlines under `pages` and `journals`. */
import type { IntegrationInput } from '../../../entities/integration-plan.entity.ts';
import type { IntegrationAdapter } from '../../../integration-provider.types.ts';
import {
  fileStem,
  markdownNote,
  markdownPlan,
  noteText,
  visibleFiles
} from '../../../support/markdown-notes.ts';
import { noteTitle } from '../../../support/note-plan.ts';
import type { ReadNote } from '../../../support/note-plan.ts';

type File = IntegrationInput['files'][number];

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

const blockId = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

const blockReference = new RegExp(`\\(\\((${blockId})\\)\\)`, 'g');

const labelledBlock = new RegExp(`\\[([^\\]\\n]+)\\]\\(\\(\\(${blockId}\\)\\)\\)`, 'g');

/** The first line of every block that another block may quote by its id. */
function referencedBlocks(texts: readonly string[]) {
  const blocks = new Map<string, string>();
  const identity = new RegExp(`^[ \\t]+id:: (${blockId})$`);

  for (const text of texts) {
    let block = '';

    for (const line of text.split('\n')) {
      block = /^[ \t]*- (.*)$/.exec(line)?.[1] ?? block;
      const id = identity.exec(line)?.[1];

      if (id) blocks.set(id, block.replace(/^(?:#{1,6}|TODO|DOING|DONE|LATER|NOW|WAITING) /, ''));
    }
  }

  return blocks;
}

type Blocks = ReturnType<typeof referencedBlocks>;

/** Quotes the text behind a block id, as Logseq draws it; `within` ends blocks that quote each other. */
function quoteBlocks(text: string, blocks: Blocks, within: readonly string[] = []): string {
  return text.replace(blockReference, (reference, id: string) => {
    const block = blocks.get(id);

    return block === undefined || within.includes(id)
      ? reference
      : quoteBlocks(block, blocks, [...within, id]);
  });
}

function readableReferences(line: string, blocks: Blocks) {
  return quoteBlocks(line.replace(labelledBlock, '$1'), blocks)
    .replace(/\{\{embed (.+?)\}\}/g, '$1')
    .replace(/\[([^\]\n]+)\]\(\[\[([^\]\n]+)\]\]\)/g, '[[$2|$1]]');
}

/** Writes what Logseq draws from its own markers as Markdown, leaving code blocks untouched. */
function readableOutline(text: string, blocks: Blocks) {
  let fenced = false;

  const outline = text
    .split('\n')
    .flatMap((line) => {
      if (/^[ \t]*(?:- )?```/.test(line)) fenced = !fenced;

      if (fenced) return [line];

      if (hiddenProperty.test(line)) return [];

      return [
        readableReferences(line, blocks)
          .replace(/^([ \t]*- )DONE /, '$1[x] ')
          .replace(/^([ \t]*- )(?:TODO|DOING|LATER|NOW|WAITING) /, '$1[ ] ')
          .replace(/^([ \t]*)([^\s:`]+):: (?=\S)/, '$1**$2:** ')
      ];
    })
    .join('\n')
    .trim();

  // Logseq starts every page with one bullet, so a page of bare bullets was never written.
  return /^[-\s]*$/.test(outline) ? '' : outline;
}

function page(file: File, blocks: Blocks): ReadNote {
  const note = markdownNote(file);
  const declared = /^title:: *(.+)$/m.exec(note.text)?.[1];

  return {
    ...note,
    title: noteTitle(declared ?? journalName(file.path) ?? pageName(file.path)),
    text: readableOutline(note.text, blocks)
  };
}

const isPage = (file: File) => /\.md$/i.test(file.path);

export const logseqProvider: IntegrationAdapter = {
  id: 'logseq',
  capabilities: {
    import: {
      source: { kind: 'folder' },
      plan(input) {
        const files = visibleFiles(input).filter((file) => !file.path.startsWith('logseq/'));
        const blocks = referencedBlocks(files.filter(isPage).map((file) => noteText(file.content)));

        return markdownPlan(files, {
          read: (file) => (isPage(file) ? page(file, blocks) : null),
          aliases: (note) => [note.title, pageName(note.key)],
          // Linking to a page before writing it is how Logseq is meant to be used.
          reportMissingLinks: false
        });
      }
    }
  }
};
