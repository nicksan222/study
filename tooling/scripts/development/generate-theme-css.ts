import { Db, eq } from '@study/db';
import { themes } from '@study/db';
import { defaultThemeId, parseTheme, renderThemeCss } from '@study/theme';
import { $ } from 'bun';

const dir = (await $`mktemp -d -t study-theme-css-XXXXXX`.text()).trim();

try {
  const db = await Db.open(`${dir}/study.db`);

  try {
    const row = db.orm.select().from(themes).where(eq(themes.id, defaultThemeId)).get();

    if (!row || !row.builtin) throw new Error('Missing default theme migration');

    const theme = parseTheme(JSON.stringify(row.definition));
    const path = new URL('../../../packages/ui/src/theme.css', import.meta.url);
    const current = await Bun.file(path).text();
    const marker = '/* Generated from the T3 Code database theme. */';
    const boundary = current.indexOf(marker);

    if (boundary === -1) throw new Error('Missing generated theme CSS marker');

    const expected = `${current.slice(0, boundary).trimEnd()}\n\n${renderThemeCss(theme)}`;

    const check = Bun.argv.includes('--check');

    if (check && current !== expected) throw new Error('Theme CSS is stale. Run bun gen.');

    if (!check) await Bun.write(path, expected);
  } finally {
    db.close();
  }
} finally {
  await $`rm -rf ${dir}`;
}
