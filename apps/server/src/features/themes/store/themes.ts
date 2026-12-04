/** @file Reads and writes the theme catalog. */

import { StudyError } from '@study/contracts';
import { eq, sql, themes } from '@study/db';
import type { StoreResources } from '@study/server';
import { themeFileSchema } from '@study/theme';
import type { ThemeFile } from '@study/theme';
import { Schema } from 'effect';

function notFound(): never {
  throw new StudyError('not_found', 'Theme not found');
}

/** Theme catalog row access over one transaction. */
export function makeThemeRows({ db }: StoreResources) {
  const find = (id: string) => db.orm.query.themes.findFirst({ where: { id } }).sync();

  return {
    /** The theme's definition; throws `not_found` when it is missing. */
    get(id: string) {
      return (find(id) ?? notFound()).definition;
    },

    page({ limit, before }: { limit: number; before?: string | undefined }) {
      const rows = db.orm.query.themes
        .findMany({
          where: before === undefined ? {} : { id: { gt: before } },
          orderBy: { id: 'asc' },
          limit: limit + 1
        })
        .sync();
      const items = rows
        .slice(0, limit)
        .map((row) => ({ ...row.definition, builtin: row.builtin }));

      return { items, next: rows.length > limit ? items.at(-1)!.id : null };
    },

    /** Insert a theme, or replace a non-built-in one when `replace` is set. */
    save(theme: ThemeFile, replace: boolean) {
      const insert = db.orm.insert(themes).values({ id: theme.id, definition: theme });
      const row = replace
        ? insert
            .onConflictDoUpdate({
              target: themes.id,
              set: { definition: theme },
              setWhere: sql`${themes.builtin}=0`
            })
            .returning()
            .get()
        : insert.onConflictDoNothing().returning().get();

      if (!row) throw new StudyError('invalid_input', 'Theme already exists or is protected');

      return row.definition;
    },

    remove(id: string) {
      const row = find(id) ?? notFound();

      if (row.builtin) throw new StudyError('invalid_input', 'Built-in theme is read-only');

      db.orm.delete(themes).where(eq(themes.id, id)).run();
    },

    /** Throw unless every stored definition is a valid theme under its own id. */
    validate() {
      for (const row of db.orm.query.themes.findMany().sync()) {
        if (Schema.decodeUnknownSync(themeFileSchema)(row.definition).id !== row.id)
          throw new StudyError('invalid_input', 'Backup theme identity is invalid');
      }
    }
  };
}
