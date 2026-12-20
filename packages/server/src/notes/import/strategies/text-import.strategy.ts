import { Injectable } from '@nestjs/common';

import { SourceReadingService } from '#sources';

import { NoteImporter, NoteImportStrategy } from './note-import.strategy.ts';
import type { ImportedFile } from './note-import.strategy.ts';

/** Plain text, kept literally: its punctuation never becomes formatting. */
@Injectable()
@NoteImporter({
  format: 'text',
  extensions: ['txt', 'text'],
  mimes: ['text/plain']
})
export class TextImportStrategy extends NoteImportStrategy {
  constructor(private readonly reading: SourceReadingService) {
    super();
  }

  read(file: ImportedFile, signal?: AbortSignal) {
    const text = this.reading.readText(file.bytes, signal);

    return { title: null, markdown: this.reading.plainTextMarkdown(text) };
  }
}
