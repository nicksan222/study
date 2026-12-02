/** @file Owns theme import, editing, deletion and selection behind the feature boundary. */

import { StudyError } from '@study/contracts';
import { atomic, defineService, storeOperation } from '@study/server';
import type { Transaction } from '@study/server';
import { parseTheme } from '@study/theme';

import { ThemeStore } from '#server/features/themes/store/index';

function parse(json: string) {
  try {
    return parseTheme(json);
  } catch (error) {
    throw new StudyError('invalid_input', 'Invalid theme file', { cause: error });
  }
}

const save = (tx: Transaction, json: string, replace: boolean) =>
  tx.store(ThemeStore).saveTheme({ theme: parse(json), replace });

export const Themes = defineService(
  'study/Themes',
  {},
  () => ({
    theme: storeOperation(ThemeStore, 'theme'),
    themes: storeOperation(ThemeStore, 'themes'),
    selectedTheme: atomic((tx) => tx.store(ThemeStore).selection(undefined).selected),
    importTheme: atomic((tx, { json }: { json: string }) => save(tx, json, false)),
    saveTheme: atomic((tx, { json }: { json: string }) => save(tx, json, true)),
    deleteTheme: atomic((tx, { id }: { id: string }) => {
      const store = tx.store(ThemeStore);

      store.deleteTheme(id);

      if (store.selection(undefined).selected === id) store.setSelection(null);
    }),
    selectTheme: atomic((tx, { id }: { id: string | null }) => {
      const store = tx.store(ThemeStore);

      if (id !== null) store.theme(id);

      store.setSelection(id);
    })
  }),
  { validateBackup: (tx: Transaction) => tx.store(ThemeStore).validateBackup(undefined) }
);
