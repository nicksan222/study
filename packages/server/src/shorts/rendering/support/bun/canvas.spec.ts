import { GlobalFonts } from '@napi-rs/canvas';
import { afterEach, expect, it } from 'vite-plus/test';

import { openCanvas } from './canvas.ts';

const register = GlobalFonts.registerFromPath;

afterEach(() => {
  GlobalFonts.registerFromPath = register;
});

it('refuses to draw while a font is missing, and draws once it is there', () => {
  GlobalFonts.registerFromPath = (path, family) =>
    family === 'Study Serif' ? null : register.call(GlobalFonts, path, family);

  const missing = expect.objectContaining({
    kind: 'internal',
    message: 'The font Study Serif could not be loaded'
  });

  expect(openCanvas).toThrow(missing);
  expect(openCanvas).toThrow(missing);

  GlobalFonts.registerFromPath = register;
  openCanvas();

  expect(GlobalFonts.has('Study Serif')).toBe(true);
});
