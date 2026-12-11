import { strToU8, zipSync } from 'fflate';
import { describe, expect, test } from 'vite-plus/test';

import { nextZipEntry, openZip, readZipXml } from './zip.decoder.ts';

const xml = '<part>café</part>';

describe('Office archive reader', () => {
  test('reads UTF-8 XML lazily and reports exhaustion after the last entry', async () => {
    const data = zipSync({ 'part.xml': strToU8(xml) });
    const padded = new Uint8Array(data.length + 2);

    padded.set(data, 1);
    const zip = await openZip(padded.subarray(1, -1));

    try {
      const entry = await nextZipEntry(zip);

      expect(entry?.fileName).toBe('part.xml');
      await expect(readZipXml(zip, entry!, strToU8(xml).length)).resolves.toBe(xml);
      await expect(nextZipEntry(zip)).resolves.toBeNull();
    } finally {
      zip.close();
    }
  });

  test('rejects XML over the entry budget or when the caller has cancelled', async () => {
    const zip = await openZip(zipSync({ 'part.xml': strToU8(xml) }));

    try {
      const entry = await nextZipEntry(zip);

      await expect(readZipXml(zip, entry!, 4)).rejects.toMatchObject({ kind: 'invalid_input' });
      await expect(readZipXml(zip, entry!, 128, AbortSignal.abort())).rejects.toMatchObject({
        kind: 'cancelled'
      });
    } finally {
      zip.close();
    }
  });
});
