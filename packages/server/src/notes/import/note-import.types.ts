import type { NoteImporterOptions, NoteImportStrategy } from './strategies/note-import.strategy.ts';

/** What to import: an uploaded file or a web address. */
export type NoteImportSource =
  | { readonly kind: 'file'; readonly name: string; readonly bytes: Uint8Array }
  | { readonly kind: 'url'; readonly url: string };

/** An imported note's body and title; a null title leaves naming to the notes service. */
export interface ImportedNote {
  readonly title: string | null;
  readonly markdown: string;
}

/** A discovered strategy with the formats its decorator declares. */
export interface Importer {
  readonly options: NoteImporterOptions;
  readonly strategy: NoteImportStrategy;
}
