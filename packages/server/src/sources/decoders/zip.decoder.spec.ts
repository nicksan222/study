import { strToU8, zipSync } from 'fflate';
import { describe, expect, test } from 'vite-plus/test';

import { nextZipEntry, openZip, readZipXml } from './zip.decoder.ts';

const xml = '<part>café</part>';

/** Rewrites the size the central directory declares for the only entry. */
function declaringSize(archive: Uint8Array, size: number): Uint8Array {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);

  for (let offset = 0; ; offset++) {
    if (view.getUint32(offset, true) !== 0x02014b50) continue;

    view.setUint32(offset + 24, size, true);

    return archive;
  }
}

function incompressibleText(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let state = 1;

  for (let index = 0; index < length; index++) {
    state = (state * 1103515245 + 12345) >>> 0;
    bytes[index] = 97 + ((state >>> 16) % 26);
  }

  return bytes;
}

describe('Office archive reader', () => {
  test('reads UTF-8 XML lazily and reports exhaustion after the last entry', async () => {
    const data = zipSync({ 'part.xml': strToU8(xml) });
    const padded = new Uint8Array(data.length + 2);

    padded.set(data, 1);
    const zip = await openZip(padded.subarray(1, -1));

    const entry = await nextZipEntry(zip);

    expect(entry?.fileName).toBe('part.xml');
    await expect(readZipXml(zip, entry!, strToU8(xml).length)).resolves.toBe(xml);
    await expect(nextZipEntry(zip)).resolves.toBeNull();
  });

  test('rejects XML over the entry budget or when the caller has cancelled', async () => {
    const zip = await openZip(zipSync({ 'part.xml': strToU8(xml) }));

    const entry = await nextZipEntry(zip);

    await expect(readZipXml(zip, entry!, 4)).rejects.toMatchObject({ kind: 'invalid_input' });
    await expect(readZipXml(zip, entry!, 128, AbortSignal.abort())).rejects.toMatchObject({
      kind: 'cancelled'
    });
  });

  test('reads a stored entry', async () => {
    const zip = await openZip(zipSync({ 'part.xml': [strToU8(xml), { level: 0 }] }));
    const entry = await nextZipEntry(zip);

    expect(entry?.compressionMethod).toBe(0);
    await expect(readZipXml(zip, entry!, 128)).resolves.toBe(xml);
  });

  test.each([
    ['more', 4],
    ['less', 4096]
  ])('rejects an entry that inflates to %s than its declared size', async (_name, declared) => {
    const zip = await openZip(
      declaringSize(zipSync({ 'part.xml': strToU8(xml.repeat(8)) }), declared)
    );
    const entry = await nextZipEntry(zip);

    await expect(readZipXml(zip, entry!, 1024 * 1024)).rejects.toMatchObject({
      kind: 'invalid_input'
    });
  });

  test('rejects bytes that are not an archive and entry names that leave it', async () => {
    await expect(openZip(strToU8(xml))).rejects.toMatchObject({ kind: 'invalid_input' });

    const zip = await openZip(zipSync({ '../part.xml': strToU8(xml) }));

    await expect(nextZipEntry(zip)).rejects.toMatchObject({ kind: 'invalid_input' });
  });

  test('stops inflating a large entry once the caller cancels', async () => {
    const text = incompressibleText(3 * 1024 * 1024);
    const zip = await openZip(zipSync({ 'part.xml': text }));
    const entry = await nextZipEntry(zip);
    const controller = new AbortController();

    await expect(readZipXml(zip, entry!, text.length)).resolves.toHaveLength(text.length);

    setTimeout(() => controller.abort(), 0);

    await expect(readZipXml(zip, entry!, text.length, controller.signal)).rejects.toMatchObject({
      kind: 'cancelled'
    });
  });
});
