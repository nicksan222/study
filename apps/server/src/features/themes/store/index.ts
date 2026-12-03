/** @file Persists the theme catalog and the selected theme preference. */

import { StudyError, themePageInputSchema, themePageSchema } from '@study/contracts';
import { and, eq, gt, preferences, sql, themes } from '@study/db';
import { defineStore, storeMutation, storeQuery } from '@study/server';
import { themeFileSchema } from '@study/theme';
import { Schema } from 'effect';

const selectedTheme = and(eq(preferences.scope, 'theme'), eq(preferences.key, 'selected'));

export const ThemeStore = defineStore({
  name: 'study/ThemeStore',
  entity: { singular: 'theme', plural: 'themes' },
  make: ({ db }) => {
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
        }),
        selection: storeQuery({
          role: 'required',
          input: Schema.Void,
          output: Schema.Struct({ selected: Schema.NullOr(Schema.String) }),
          run: () => {
            const row = db.orm.select().from(preferences).where(selectedTheme).get();

            if (!row) return { selected: null };

            const value: unknown = JSON.parse(row.value);

            return { selected: typeof value === 'string' ? value : null };
          }
        }),
        validateBackup: storeQuery({
          role: 'required',
          input: Schema.Void,
          output: Schema.Boolean,
          run: () => {
            for (const row of db.orm.select().from(themes).all()) {
              const theme = Schema.decodeUnknownSync(themeFileSchema)(row.definition);

              if (theme.id !== row.id)
                throw new StudyError('invalid_input', 'Backup theme identity is invalid');
            }

            return true;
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
        }),
        setSelection: storeMutation({
          changes: ['themes'],
          input: Schema.NullOr(Schema.String),
          output: Schema.Void,
          run: (value) => {
            db.orm
              .insert(preferences)
              .values({ scope: 'theme', key: 'selected', value: JSON.stringify(value) })
              .onConflictDoUpdate({
                target: [preferences.scope, preferences.key],
                set: { value: JSON.stringify(value) }
              })
              .run();
          }
        })
      }
    };
  }
});
