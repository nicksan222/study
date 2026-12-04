import { themeColorKeys } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { parseTheme, serializeTheme, ThemeFileError, renderThemeCss } from './index.ts';

test('portable themes round trip and reject unsafe or unknown data', () => {
  const theme = {
    version: 1 as const,
    id: 'ocean',
    name: 'Ocean',
    colors: { primary: '#123456' },
    dark: { primary: 'rgb(1, 2, 3)' }
  };

  expect(parseTheme(serializeTheme(theme))).toStrictEqual(theme);

  for (const input of [
    '{',
    'null',
    '{}',
    JSON.stringify({ ...theme, version: 2 }),
    JSON.stringify({ ...theme, colors: { unknown: 'red' } }),
    JSON.stringify({ ...theme, colors: { primary: 'red; color: blue' } }),
    JSON.stringify({ ...theme, colors: { primary: 'garbage' } }),
    JSON.stringify({ ...theme, colors: { primary: 'rgb(foo)' } }),
    JSON.stringify({ ...theme, id: '' }),
    JSON.stringify({ ...theme, extra: true }),
    '{"version":1,"id":"x","name":"X","colors":{"__proto__":"red"}}'
  ])
    expect(() => parseTheme(input)).toThrow(ThemeFileError);
});

test('normalizes metadata and accepts supported CSS color spaces in every variant', () => {
  for (const color of [
    '#abc',
    '#12345678',
    'rebeccapurple',
    'rgb(1 2 3 / 50%)',
    'hsl(120 50% 50%)',
    'oklch(60% 0.1 120)',
    'color(display-p3 1 0 0)'
  ]) {
    const parsed = parseTheme(
      JSON.stringify({
        version: 1,
        id: 'theme_1.dark',
        name: '  Tema è bello  ',
        colors: { primary: ` ${color} ` },
        light: { background: color },
        dark: { foreground: color }
      })
    );

    expect(parsed.name).toBe('Tema è bello');
    expect(parsed.colors?.primary).toBe(color);
    expect(parsed.light?.background).toBe(color);
    expect(parsed.dark?.foreground).toBe(color);
  }
});

test('rejects invalid containers, metadata, palettes, and context-dependent colors with a typed error', () => {
  const base = { version: 1, id: 'valid', name: 'Valid' };
  const invalid = [
    [],
    true,
    1,
    'theme',
    { ...base, id: '_invalid' },
    { ...base, id: 'a'.repeat(129) },
    { ...base, name: ' ' },
    { ...base, name: 'a'.repeat(129) },
    { ...base, name: 'bad\nname' },
    { ...base, name: 'trailing control\n' },
    { ...base, name: ` ${'a'.repeat(128)}` },
    { ...base, name: 1 },
    { ...base, colors: null },
    { ...base, light: [] },
    { ...base, dark: 'red' },
    { ...base, colors: { primary: 1 } },
    { ...base, colors: { primary: '' } }
  ];

  for (const value of invalid)
    expect(() => parseTheme(JSON.stringify(value))).toThrow(ThemeFileError);

  for (const color of [
    'currentColor',
    'var(--primary)',
    'url(https://example.com)',
    'red !important',
    'rgb(1 2 3); color: red',
    'red blue'
  ]) {
    expect(() => parseTheme(JSON.stringify({ ...base, colors: { primary: color } }))).toThrow(
      ThemeFileError
    );
  }

  expect(() => parseTheme(' '.repeat(65537))).toThrow(ThemeFileError);
});

test('accepts boundary metadata and payload sizes and every registered semantic color role', () => {
  const colors = Object.fromEntries(themeColorKeys.map((key) => [key, '#123456']));
  const file = { version: 1 as const, id: 'a'.repeat(128), name: 'A'.repeat(128), colors };
  const json = JSON.stringify(file);

  expect(parseTheme(json.padEnd(65536, ' '))).toStrictEqual(file);
  expect(() => parseTheme(json.padEnd(65537, ' '))).toThrow(ThemeFileError);
});

test('export validates, normalizes and round trips without mutating its input', () => {
  const file = {
    version: 1 as const,
    id: 'export',
    name: '  Export  ',
    colors: { primary: '  #abc  ' },
    light: {},
    dark: { background: 'black' }
  };
  const before = JSON.stringify(file);
  const exported = serializeTheme(file);

  expect(JSON.stringify(file)).toBe(before);
  expect(serializeTheme(parseTheme(exported))).toBe(exported);
  expect(parseTheme(exported).name).toBe('Export');
  expect(() => serializeTheme({ ...file, colors: { primary: 'not-a-color' } })).toThrow(
    ThemeFileError
  );
});

test('CSS rendering merges common colors before each appearance override', () => {
  const css = renderThemeCss({
    version: 1,
    id: 'css',
    name: 'CSS',
    colors: { primary: 'red', foreground: 'white' },
    light: { primary: 'blue' },
    dark: { background: 'black' }
  });

  expect(css).toMatch(/:root \{\n  --primary: blue;\n  --foreground: white;/);
  expect(css).toMatch(
    /:root\.dark \{\n  --primary: red;\n  --foreground: white;\n  --background: black;/
  );
});
