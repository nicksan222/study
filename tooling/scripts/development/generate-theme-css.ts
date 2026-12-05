import { defaultThemeCss } from '@study/server/theme-css';

const path = new URL('../../../packages/ui/src/theme.css', import.meta.url);

const current = await Bun.file(path).text();

const marker = '/* Generated from the T3 Code database theme. */';

const boundary = current.indexOf(marker);

if (boundary === -1) throw new Error('Missing generated theme CSS marker');

const expected = `${current.slice(0, boundary).trimEnd()}\n\n${await defaultThemeCss()}`;

const check = Bun.argv.includes('--check');

if (check && current !== expected) throw new Error('Theme CSS is stale. Run bun gen.');

if (!check) await Bun.write(path, expected);
