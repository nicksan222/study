/** @file Composes themes persistence with canonical typed store declarations. */

import { StudyError, themeFileSchema } from '@study/contracts';
import { themes } from '@study/db';
import { defineStore, storeQuery } from '@study/server';
import { Schema } from 'effect';

import { makeThemeSelectionStore } from './selection.ts';
import { makeThemeStore } from './themes.ts';

export const ThemeBackupStore = defineStore({
  name: 'study/ThemeBackupStore',
  entity: { singular: 'backupTheme', plural: 'backupThemes' },
  make: ({ db }) => ({
    queries: {
      backupTheme: storeQuery({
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
    mutations: {}
  })
});

export const ThemeSelectionStore = defineStore({
  name: 'study/ThemeSelectionStore',
  entity: { singular: 'selection', plural: 'selections' },
  make: (resources) => makeThemeSelectionStore(resources)
});

export const ThemeStore = defineStore({
  name: 'study/ThemeStore',
  entity: { singular: 'theme', plural: 'themes' },
  make: (resources) => makeThemeStore(resources)
});
