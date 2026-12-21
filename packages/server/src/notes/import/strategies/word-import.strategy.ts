import { Injectable } from '@nestjs/common';

import { SourceReadingService } from '#sources';

import { NoteImporter, NoteImportStrategy } from './note-import.strategy.ts';
import type { ImportedFile } from './note-import.strategy.ts';

/** A Word document's text, headings, lists and tables. */
@Injectable()
@NoteImporter({
  format: 'word',
  extensions: ['docx'],
  mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document']
})
export class WordImportStrategy extends NoteImportStrategy {
  constructor(private readonly reading: SourceReadingService) {
    super();
  }

  read(file: ImportedFile, signal?: AbortSignal) {
    return this.reading.readWordDocument(file.bytes, signal);
  }
}
