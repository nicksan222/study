import { test } from 'vite-plus/test';

import { fontConfiguration, missingCaptureFonts } from './capture-fonts.ts';

test('the capture configuration reads nothing the host can change', async ({ expect }) => {
  const configuration = await Bun.file(fontConfiguration).text();

  expect(configuration).toContain('<include>/usr/share/fontconfig/conf.avail/');
  expect(configuration).not.toMatch(/<(?:include|dir)[^>]*>(?!\/usr\/share\/font)/);
});

test('missing capture fonts are named', async ({ expect }) => {
  const present = Bun.fileURLToPath(import.meta.url);
  const missing = await missingCaptureFonts([present, '/absent/Sans.ttf']);

  expect(missing).toContain('/absent/Sans.ttf');
  expect(missing).not.toContain(present);
});
