import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';

import { SourceReadingService } from '#sources';
import type { ReadDocument } from '#sources';

import * as featureErrors from '../errors.ts';
import type { ImportedNote, Importer, NoteImportSource } from './note-import.types.ts';
import { NoteImporter, NoteImportStrategy } from './strategies/note-import.strategy.ts';
import type { ImportedFile, NoteImportFormat } from './strategies/note-import.strategy.ts';

/** Matches the longest note title the notes service accepts. */
const titleLimit = 200;

/** Files larger than this are not notes; the same bound applies to fetched pages. */
const maxBytes = 16 * 1024 * 1024;

const leadingHeading = /^#[ \t]+(.+?)[ \t#]*(?:\n+|$)/;

function extension(name: string): string | null {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());

  return match?.[1] ? match[1].toLowerCase() : null;
}

function baseName(name: string): string {
  const file = name.split(/[\\/]/).pop() ?? name;

  return file.replace(/\.[a-z0-9]+$/i, '').trim();
}

function mediaType(mime: string): string {
  return mime.split(';')[0]?.trim().toLowerCase() ?? '';
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function boundedTitle(value: string): string {
  const title = oneLine(value);

  return title.length > titleLimit ? `${title.slice(0, titleLimit - 1).trimEnd()}…` : title;
}

/** Removes the escapes and emphasis a Markdown heading may carry, leaving its words. */
function headingText(value: string): string {
  return oneLine(value.replace(/\\([\\`*_[\]<>|~$#.+=-])/g, '$1').replace(/[*_`]/g, ''));
}

/** The body without a leading heading that repeats the title, and the title it gives an untitled read. */
function titled(read: ReadDocument): { title: string; markdown: string } {
  const markdown = read.markdown
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*\n/, '')
    .trimEnd();
  const title = read.title === null ? '' : oneLine(read.title);
  const heading = leadingHeading.exec(markdown);

  if (!heading?.[1]) return { title, markdown };

  const text = headingText(heading[1]);

  // A document that opens with its own title should not repeat it under the note's title.
  return !title || text.toLowerCase() === title.toLowerCase()
    ? { title: title || text, markdown: markdown.slice(heading[0].length).trimStart() }
    : { title, markdown };
}

/**
 * Turns files and web pages into note bodies. It chooses a discovered `@NoteImporter()` strategy by
 * file extension or page media type, and owns the rules every format shares: the size bound, an
 * empty result and the note's title.
 */
@Injectable()
export class NoteImportService implements OnApplicationBootstrap {
  private importers: readonly Importer[] = [];

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly reading: SourceReadingService
  ) {}

  onApplicationBootstrap(): void {
    const importers = new Map<NoteImportFormat, Importer>();

    for (const wrapper of this.discovery.getProviders({ metadataKey: NoteImporter.KEY })) {
      const options = this.discovery.getMetadataByDecorator(NoteImporter, wrapper);
      const instance: unknown = wrapper.instance;

      if (!options || !(instance instanceof NoteImportStrategy))
        throw featureErrors.internalFailure(`${wrapper.name} is not a note importer`);

      if (importers.has(options.format))
        throw featureErrors.internalFailure(`More than one note importer for ${options.format}`);

      importers.set(options.format, { options, strategy: instance });
    }

    this.importers = [...importers.values()];
  }

  /** Reads a file or page into a titled Markdown body. */
  async read(source: NoteImportSource, signal?: AbortSignal): Promise<ImportedNote> {
    if (source.kind === 'file') {
      const strategy = this.byExtension(source.name);

      if (!strategy) throw featureErrors.unsupportedImportFormat();

      return this.note(
        strategy,
        { name: source.name, bytes: source.bytes },
        baseName(source.name),
        signal
      );
    }

    const page = await this.reading.fetchPage(source.url, signal);
    const strategy = this.byMime(page.mime) ?? this.byExtension(page.name);

    if (!strategy) throw featureErrors.unsupportedImportFormat();

    return this.note(strategy, { name: page.name, bytes: page.bytes, url: page.url }, null, signal);
  }

  private byExtension(name: string) {
    const found = extension(name);

    return found === null
      ? undefined
      : this.importers.find(({ options }) => options.extensions.includes(found))?.strategy;
  }

  private byMime(mime: string) {
    const type = mediaType(mime);

    return this.importers.find(({ options }) => options.mimes.includes(type))?.strategy;
  }

  private async note(
    strategy: NoteImportStrategy,
    file: ImportedFile,
    fallbackTitle: string | null,
    signal?: AbortSignal
  ): Promise<ImportedNote> {
    if (file.bytes.byteLength > maxBytes) throw featureErrors.importTooLarge();

    const { title, markdown } = titled(await strategy.read(file, signal));

    if (!/\S/.test(markdown) && !title) throw featureErrors.nothingToImport();

    const named = title || oneLine(fallbackTitle ?? '');

    return {
      title: named ? boundedTitle(named) : null,
      markdown
    };
  }
}
