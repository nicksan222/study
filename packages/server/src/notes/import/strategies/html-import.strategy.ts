import { Injectable } from '@nestjs/common';

import { SourceReadingService } from '#sources';

import { NoteImporter, NoteImportStrategy } from './note-import.strategy.ts';
import type { ImportedFile } from './note-import.strategy.ts';

/** The readable body of a web page or saved HTML file, titled as the page is. */
@Injectable()
@NoteImporter({
  format: 'html',
  extensions: ['html', 'htm', 'xhtml'],
  mimes: ['text/html', 'application/xhtml+xml']
})
export class HtmlImportStrategy extends NoteImportStrategy {
  constructor(private readonly reading: SourceReadingService) {
    super();
  }

  read(file: ImportedFile, signal?: AbortSignal) {
    return this.reading.readHtml(
      file.url === undefined ? { bytes: file.bytes } : { bytes: file.bytes, url: file.url },
      signal
    );
  }
}
