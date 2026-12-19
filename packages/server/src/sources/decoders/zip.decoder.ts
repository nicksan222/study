/** @file Reads Office package entries directly from the original archive. */

import { Inflate } from 'fflate';

import * as featureErrors from '../errors.ts';
import { SourceRead } from './common.decoder.ts';

/** An open archive whose central directory is read one entry at a time. */
export interface ZipArchive {
  readonly entryCount: number;
  readonly bytes: Uint8Array;
  readonly view: DataView;
  /** Where the next central directory header starts. */
  cursor: number;
  entriesRead: number;
  /** Bytes inflated since the read last let other work run. */
  inflated: number;
}

export interface ZipEntry {
  readonly fileName: string;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly compressionMethod: number;
  readonly encrypted: boolean;
  readonly localHeaderOffset: number;
}

const END_SIZE = 22,
  ZIP64_LOCATOR_SIZE = 20,
  MAX_COMMENT_SIZE = 0xffff,
  UNKNOWN_32 = 0xffffffff,
  STORED = 0,
  DEFLATED = 8,
  // A compressed byte inflates to at most 1032, so each push stays within a few megabytes.
  INFLATE_INPUT_BYTES = 4096,
  YIELD_AFTER_BYTES = 1024 * 1024;

const cp437 =
  '\u0000☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼ !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~⌂ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';

function uint64(view: DataView, offset: number): number {
  return Number(view.getBigUint64(offset, true));
}

function endOfCentralDirectory(view: DataView): number {
  const first = Math.max(0, view.byteLength - (ZIP64_LOCATOR_SIZE + END_SIZE + MAX_COMMENT_SIZE));

  for (let offset = view.byteLength - END_SIZE; offset >= first; offset--) {
    if (view.getUint32(offset, true) !== 0x06054b50) continue;

    if (view.getUint16(offset + 20, true) !== view.byteLength - offset - END_SIZE)
      throw featureErrors.invalidInput('Invalid zip comment length');

    return offset;
  }

  throw featureErrors.invalidInput('End of central directory record not found');
}

export async function openZip(bytes: Uint8Array): Promise<ZipArchive> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = endOfCentralDirectory(view);
  const locator = end - ZIP64_LOCATOR_SIZE;
  let disk = view.getUint16(end + 4, true);
  let entryCount = view.getUint16(end + 10, true);
  let cursor = view.getUint32(end + 16, true);

  if (locator >= 0 && view.getUint32(locator, true) === 0x07064b50) {
    const record = uint64(view, locator + 8);

    if (view.getUint32(record, true) !== 0x06064b50)
      throw featureErrors.invalidInput('Invalid zip64 end of central directory record');

    disk = view.getUint32(record + 16, true);
    entryCount = uint64(view, record + 32);
    cursor = uint64(view, record + 48);
  }

  if (disk !== 0) throw featureErrors.invalidInput('Multi-disk zip files are not supported');

  return { entryCount, bytes, view, cursor, entriesRead: 0, inflated: 0 };
}

function fileName(bytes: Uint8Array, utf8: boolean): string {
  const name = utf8
    ? new TextDecoder().decode(bytes)
    : Array.from(bytes, (byte) => cp437[byte]).join('');

  if (name.includes('\\'))
    throw featureErrors.invalidInput(`Invalid characters in zip entry name: ${name}`);

  if (/^[a-zA-Z]:|^\//.test(name))
    throw featureErrors.invalidInput(`Absolute zip entry name: ${name}`);

  if (name.split('/').includes('..'))
    throw featureErrors.invalidInput(`Invalid relative zip entry name: ${name}`);

  return name;
}

/** The 64-bit sizes and offset a zip64 extra field holds for the header fields left at their maximum. */
function zip64Fields(extra: DataView, saturated: readonly boolean[]): (number | undefined)[] {
  for (let offset = 0; offset < extra.byteLength - 3;) {
    const id = extra.getUint16(offset, true);
    const end = offset + 4 + extra.getUint16(offset + 2, true);

    if (end > extra.byteLength)
      throw featureErrors.invalidInput('Zip extra field exceeds its buffer');

    if (id === 0x0001) {
      let field = offset + 4;

      return saturated.map((needed) => {
        if (!needed) return undefined;

        if (field + 8 > end) throw featureErrors.invalidInput('Zip64 extra field is incomplete');

        field += 8;

        return uint64(extra, field - 8);
      });
    }

    offset = end;
  }

  return [];
}

export async function nextZipEntry(zip: ZipArchive): Promise<ZipEntry | null> {
  if (zip.entriesRead === zip.entryCount) return null;

  const { view, cursor } = zip;

  if (view.getUint32(cursor, true) !== 0x02014b50)
    throw featureErrors.invalidInput('Invalid central directory file header');

  const flags = view.getUint16(cursor + 8, true);
  const compressionMethod = view.getUint16(cursor + 10, true);
  const nameLength = view.getUint16(cursor + 28, true);
  const extraLength = view.getUint16(cursor + 30, true);
  const commentLength = view.getUint16(cursor + 32, true);
  const sizes = [
    view.getUint32(cursor + 24, true),
    view.getUint32(cursor + 20, true),
    view.getUint32(cursor + 42, true)
  ] as const;
  const nameStart = cursor + 46;
  const next = nameStart + nameLength + extraLength + commentLength;

  if (flags & 0x40) throw featureErrors.invalidInput('Strong zip encryption is not supported');

  if (next > view.byteLength)
    throw featureErrors.invalidInput('Unexpected end of zip central directory');

  const wide = zip64Fields(
    new DataView(view.buffer, view.byteOffset + nameStart + nameLength, extraLength),
    sizes.map((size) => size === UNKNOWN_32)
  );
  const [uncompressedSize, compressedSize, localHeaderOffset] = sizes.map(
    (size, index) => wide[index] ?? size
  ) as [number, number, number];
  const encrypted = (flags & 0x1) !== 0;

  if (compressionMethod === STORED && compressedSize !== uncompressedSize + (encrypted ? 12 : 0))
    throw featureErrors.invalidInput('Stored zip entry sizes do not match');

  const entry = {
    fileName: fileName(
      zip.bytes.subarray(nameStart, nameStart + nameLength),
      (flags & 0x800) !== 0
    ),
    compressedSize,
    uncompressedSize,
    compressionMethod,
    encrypted,
    localHeaderOffset
  };

  zip.cursor = next;
  zip.entriesRead += 1;

  return entry;
}

function compressedData(zip: ZipArchive, entry: ZipEntry): Uint8Array {
  if (entry.encrypted) throw featureErrors.invalidInput('Zip entry is encrypted');

  if (entry.compressionMethod !== STORED && entry.compressionMethod !== DEFLATED)
    throw featureErrors.invalidInput(
      `Unsupported zip compression method: ${entry.compressionMethod}`
    );

  const header = entry.localHeaderOffset;

  if (zip.view.getUint32(header, true) !== 0x04034b50)
    throw featureErrors.invalidInput('Invalid local file header');

  const start =
    header + 30 + zip.view.getUint16(header + 26, true) + zip.view.getUint16(header + 28, true);

  if (start + entry.compressedSize > zip.bytes.byteLength)
    throw featureErrors.invalidInput('Zip entry data overflows the archive');

  return zip.bytes.subarray(start, start + entry.compressedSize);
}

/** Lets timers and aborts run: inflating is synchronous, unlike the reads around it. */
function pause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function readZipXml(
  zip: ZipArchive,
  entry: ZipEntry,
  limit: number,
  signal?: AbortSignal
): Promise<string> {
  const source = new SourceRead(signal);

  source.proceed();

  const data = compressedData(zip, entry);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const accept = (chunk: Uint8Array<ArrayBuffer>) => {
    size += chunk.length;
    zip.inflated += chunk.length;

    if (size > entry.uncompressedSize || size > limit)
      throw featureErrors.invalidInput('Office XML exceeds the size limit');

    chunks.push(chunk);
  };

  if (entry.compressionMethod === STORED) accept(data.slice());
  else {
    const inflate = new Inflate((chunk) => accept(chunk as Uint8Array<ArrayBuffer>));

    for (let offset = 0; offset < data.length; offset += INFLATE_INPUT_BYTES) {
      const end = offset + INFLATE_INPUT_BYTES;

      inflate.push(data.subarray(offset, end), end >= data.length);

      if (zip.inflated >= YIELD_AFTER_BYTES) {
        zip.inflated = 0;
        await pause();
        source.proceed();
      }
    }
  }

  if (size < entry.uncompressedSize)
    throw featureErrors.invalidInput('Zip entry is shorter than its declared size');

  return new TextDecoder('utf-8', { fatal: true }).decode(await new Blob(chunks).arrayBuffer());
}
