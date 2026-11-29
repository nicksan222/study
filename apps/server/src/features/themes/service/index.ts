/** @file Registers the themes service operations and acquires shared resources. */

import { defineService, useStore } from '@study/server';

import { ThemeSelectionStore, ThemeStore } from '#server/features/themes/store/index';

import { deleteTheme } from './delete-theme.ts';
import { exportTheme } from './export-theme.ts';
import { importTheme } from './import-theme.ts';
import { listThemes } from './list-themes.ts';
import { saveTheme } from './save-theme.ts';
import { selectTheme } from './select-theme.ts';
import { selectedTheme } from './selected-theme.ts';

export const Themes = defineService('study/Themes', function* () {
  const themes = yield* useStore(ThemeStore);
  const selection = yield* useStore(ThemeSelectionStore);

  return {
    theme: themes.theme,
    findTheme: themes.findTheme,
    themes: listThemes(themes.themes),
    selectedTheme: selectedTheme(selection.selection),
    exportTheme: exportTheme(themes.theme),
    importTheme,
    saveTheme,
    deleteTheme,
    selectTheme
  };
});
