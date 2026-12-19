/** @file Reads Office package entries directly from the original archive. */

import { Uint8ArrayReader, ZipReader } from '@zip.js/zip.js';
import type { Entry } from '@zip.js/zip.js';

import * as featureErrors from '../errors.ts';
import { SourceRead, orStudyError } from './common.decoder.ts';

export type ZipEntry = Entry;

/** An open archive whose central directory is read one entry at a time. */
export type ZipArchive = AsyncGenerator<ZipEntry, unknown>;

// Inflating runs without returning to the event loop, so the read pauses to let aborts arrive.
const YIELD_AFTER_BYTES = 1024 * 1024;

const invalidArchive = orStudyError('invalid_input', 'Invalid zip archive');

export function openZip(bytes: Uint8Array): ZipArchive {
  return new ZipReader(new Uint8ArrayReader(bytes)).getEntriesGenerator();
}

export async function nextZipEntry(zip: ZipArchive): Promise<ZipEntry | null> {
  const next = await zip.next().catch((error: unknown) => {
    throw invalidArchive(error);
  });

  if (next.done) return null;

  if (next.value.filename.includes('\\'))
    throw featureErrors.invalidInput('Invalid characters in zip entry name');

  return next.value;
}

export async function readZipXml(
  entry: ZipEntry,
  limit: number,
  signal?: AbortSignal
): Promise<string> {
  const source = new SourceRead(signal);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0,
    unyielded = 0;

  source.proceed();

  if (entry.directory) throw featureErrors.invalidInput('Zip entry is a directory');

  try {
    await entry.getData(
      new WritableStream<Uint8Array<ArrayBuffer>>({
        async write(chunk) {
          size += chunk.length;
          unyielded += chunk.length;

          if (size > limit) throw featureErrors.invalidInput('Office XML exceeds the size limit');

          chunks.push(chunk);

          if (unyielded < YIELD_AFTER_BYTES) return;

          unyielded = 0;
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }),
      { signal, useWebWorkers: false }
    );
  } catch (error) {
    source.proceed();

    throw invalidArchive(error);
  }

  return new TextDecoder('utf-8', { fatal: true }).decode(await new Blob(chunks).arrayBuffer());
}
