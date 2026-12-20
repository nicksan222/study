import { Injectable } from '@nestjs/common';
import { load } from 'cheerio';
import sniffEncoding from 'html-encoding-sniffer';

import { HttpFetch } from '#core/http';

import { DEFAULT_MAX_BYTES, SourceRead } from './decoders/common.decoder.ts';
import { decodeHtml } from './decoders/html.decoder.ts';
import { fetchLink } from './decoders/link.decoder.ts';
import { decodeOffice } from './decoders/office.decoder.ts';
import type { FetchedPage, ReadDocument } from './source-reading.service.types.ts';
import { documentMarkdown, escapeMarkdown } from './support/markdown.shared.ts';

function titleText(value: string | undefined): string | null {
  const title = value?.replace(/\s+/g, ' ').trim();

  return title ? title : null;
}

/** The page title a reader would see: its social title, then its `<title>`, then its first heading. */
function htmlTitle(bytes: Uint8Array): string | null {
  const encoding = sniffEncoding(bytes);
  const $ = load(
    new TextDecoder(encoding === 'replacement' ? 'windows-1252' : encoding).decode(bytes)
  );

  return (
    titleText($('meta[property="og:title"]').attr('content')) ??
    titleText($('head > title').first().text()) ??
    titleText($('h1').first().text())
  );
}

/**
 * Reads documents and web pages into Markdown for other features, with the same decoders, size
 * bound and link rules that source ingestion uses.
 */
@Injectable()
export class SourceReadingService {
  constructor(private readonly http: HttpFetch) {}

  /**
   * Decodes a text file: UTF-8 when the bytes are valid UTF-8, Windows-1252 otherwise, without a
   * byte order mark and with every line ending as `\n`.
   */
  readText(bytes: Uint8Array, signal?: AbortSignal): string {
    new SourceRead(signal).accept(bytes, DEFAULT_MAX_BYTES);

    let text: string;

    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('windows-1252').decode(bytes);
    }

    return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }

  /** Markdown that shows `text` literally, so its punctuation never turns into formatting. */
  plainTextMarkdown(text: string): string {
    return escapeMarkdown(text);
  }

  /** Fetches one HTTP(S) page, validating every redirect and bounding its size and time. */
  fetchPage(address: string, signal?: AbortSignal): Promise<FetchedPage> {
    return fetchLink(address, {
      maxBytes: DEFAULT_MAX_BYTES,
      signal,
      fetch: (url, init) => this.http.fetch(url, init)
    });
  }

  /** The readable body of an HTML page, without navigation and other page chrome. */
  readHtml(input: { bytes: Uint8Array; url?: string }, signal?: AbortSignal): ReadDocument {
    new SourceRead(signal).accept(input.bytes, DEFAULT_MAX_BYTES);

    return {
      title: htmlTitle(input.bytes),
      markdown: documentMarkdown(decodeHtml(input, signal))
    };
  }

  /** The text, headings, lists and tables of a Word (.docx) document. */
  async readWordDocument(bytes: Uint8Array, signal?: AbortSignal): Promise<ReadDocument> {
    new SourceRead(signal).accept(bytes, DEFAULT_MAX_BYTES);

    const document = await decodeOffice({ kind: 'document', bytes }, signal);

    return { title: null, markdown: documentMarkdown(document) };
  }
}
