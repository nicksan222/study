import { DiscoveryService } from '@nestjs/core';

import type { ReadDocument } from '#sources';

export type NoteImportFormat = 'html' | 'markdown' | 'text' | 'word';

/** One file to read into a note: its name, bytes and, for a fetched page, its address. */
export interface ImportedFile {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly url?: string;
}

/** Which files and pages one strategy reads. */
export interface NoteImporterOptions {
  readonly format: NoteImportFormat;
  /** Lowercase file extensions without the dot, such as `md`. */
  readonly extensions: readonly string[];
  /** Media types a fetched page may declare for this format, without parameters. */
  readonly mimes: readonly string[];
}

/**
 * Registers a strategy that reads one file format into a note. `NoteImportService` discovers it at
 * bootstrap, so adding a format needs no change to the selection code.
 */
export const NoteImporter = DiscoveryService.createDecorator<NoteImporterOptions>();

/**
 * Reads one file format as Markdown for a note body. The service owns everything that does not
 * depend on the format: choosing the strategy, the size bound, the title and empty files.
 */
export abstract class NoteImportStrategy {
  abstract read(file: ImportedFile, signal?: AbortSignal): ReadDocument | Promise<ReadDocument>;
}
