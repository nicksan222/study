/** @file Imports, replaces and deletes themes. */

import { StudyError } from '@study/contracts';
import { parseTheme } from '@study/theme';

import type { ThemeStore } from '#server/features/themes/store/index';

function parse(json: string) {
  try {
    return parseTheme(json);
  } catch (error) {
    throw new StudyError('invalid_input', 'Invalid theme file', { cause: error });
  }
}

export const importTheme = (store: ThemeStore, { json }: { json: string }) =>
  store.save(parse(json), false);

export const saveTheme = (store: ThemeStore, { json }: { json: string }) =>
  store.save(parse(json), true);

/** Deleting the selected theme falls back to the default theme. */
export const deleteTheme = (store: ThemeStore, { id }: { id: string }) => {
  store.remove(id);

  if (store.selected() === id) store.select(null);
};
