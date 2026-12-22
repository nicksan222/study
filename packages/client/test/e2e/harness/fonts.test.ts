import { test } from 'vite-plus/test';

import { missingCaptureFonts } from './fonts.ts';
import { launchOptions } from './launch.ts';

test('captures replace the host font configuration', async ({ expect }) => {
  const configuration = await Bun.file(String(launchOptions.env?.FONTCONFIG_FILE)).text();

  expect(configuration).toContain('<include>/usr/share/fontconfig/conf.avail/');
  expect(configuration).not.toMatch(/<(?:include|dir)[^>]*>(?!\/usr\/share\/font)/);
});

test('missing capture fonts are named', async ({ expect }) => {
  const present = Bun.fileURLToPath(import.meta.url);
  const missing = await missingCaptureFonts([present, '/absent/Sans.ttf']);

  expect(missing).toContain('/absent/Sans.ttf');
  expect(missing).not.toContain(present);
});
