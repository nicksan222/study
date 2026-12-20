import { Injectable } from '@nestjs/common';

import { SourceReadingService } from '#sources';

import { NoteImporter, NoteImportStrategy } from './note-import.strategy.ts';
import type { ImportedFile } from './note-import.strategy.ts';

const frontMatter = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/;

const titleField = /^title[ \t]*:[ \t]*(.*?)[ \t]*$/m;

/** The `title` field of YAML front matter, unquoted; null when it is absent or empty. */
function frontMatterTitle(yaml: string): string | null {
  const value = titleField
    .exec(yaml)?.[1]
    ?.replace(/^(["'])(.*)\1$/, '$2')
    .trim();

  return value ? value : null;
}

/** Markdown as written, without its YAML front matter, whose `title` names the note. */
@Injectable()
@NoteImporter({
  format: 'markdown',
  extensions: ['md', 'markdown', 'mdown', 'mkd'],
  mimes: ['text/markdown', 'text/x-markdown']
})
export class MarkdownImportStrategy extends NoteImportStrategy {
  constructor(private readonly reading: SourceReadingService) {
    super();
  }

  read(file: ImportedFile, signal?: AbortSignal) {
    const text = this.reading.readText(file.bytes, signal);
    const match = frontMatter.exec(text);

    if (!match) return { title: null, markdown: text };

    return { title: frontMatterTitle(match[1] ?? ''), markdown: text.slice(match[0].length) };
  }
}
