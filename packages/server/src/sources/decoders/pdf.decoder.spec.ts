import { expect, test } from 'vite-plus/test';

import { decodePdf } from './pdf.decoder.ts';

test('PDF decoding validates and counts pages', async () => {
  const fixture = await Bun.file(new URL('./fixtures/two-pages.pdf', import.meta.url)).bytes();

  expect(await decodePdf(fixture)).toBe(2);
  await expect(decodePdf(new TextEncoder().encode('not a PDF'))).rejects.toMatchObject({
    kind: 'invalid_input'
  });
});
