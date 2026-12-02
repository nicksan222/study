/** @file Owns themes within this feature. */

import {
  StudyError,
  themeFileSchema,
  themePageInputSchema,
  themePageSchema
} from '@study/contracts';
import { eq, gt, sql, themes } from '@study/db';
import { storeMutation, storeQuery } from '@study/server';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

export function makeThemeStore({ db }: StoreResources) {
  const find = (id: string) => db.orm.select().from(themes).where(eq(themes.id, id)).get();

  return {
    queries: {
      theme: storeQuery({
        role: 'required',
        input: Schema.String,
        output: themeFileSchema,
        run: (id) => {
          const row = find(id);

          if (!row) throw new StudyError('not_found', 'Theme not found');

          return row.definition;
        }
      }),
      themes: storeQuery({
        role: 'required',
        input: themePageInputSchema,
        output: themePageSchema,
        run: ({ limit, before }) => {
          const rows = db.orm
            .select()
            .from(themes)
            .where(before === undefined ? undefined : gt(themes.id, before))
            .orderBy(themes.id)
            .limit(limit + 1)
            .all();
          const items = rows
            .slice(0, limit)
            .map((row) => ({ ...row.definition, builtin: row.builtin }));

          return { items, next: rows.length > limit ? items.at(-1)!.id : null };
        }
      })
    },
    mutations: {
      saveTheme: storeMutation({
        changes: ['themes'],
        input: Schema.Struct({ theme: themeFileSchema, replace: Schema.Boolean }),
        output: themeFileSchema,
        run: ({ theme, replace }) => {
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
        }
      }),
      deleteTheme: storeMutation({
        changes: ['themes'],
        input: Schema.String,
        output: Schema.Void,
        run: (id) => {
          const row = find(id);

          if (!row) throw new StudyError('not_found', 'Theme not found');

          if (row.builtin) throw new StudyError('invalid_input', 'Built-in theme is read-only');

          db.orm.delete(themes).where(eq(themes.id, id)).run();
        }
      })
    }
  };
}
