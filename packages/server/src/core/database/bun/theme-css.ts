import { defaultThemeId, parseTheme, renderThemeCss } from '@study/theme';
import { eq } from 'drizzle-orm';

import { themes } from '../schema.ts';
import { Db } from './db.ts';

export async function defaultThemeCss(): Promise<string> {
  const db = await Db.open(':memory:');

  try {
    const row = db.orm.select().from(themes).where(eq(themes.id, defaultThemeId)).get();

    if (!row?.builtin) throw new Error('Missing default database theme');

    return renderThemeCss(parseTheme(JSON.stringify(row.definition)));
  } finally {
    db.close();
  }
}
