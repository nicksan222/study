/** @file Owns themes within this feature. */

import { StudyError } from '@study/contracts';
import { atomic, storeOperation } from '@study/server';
import type { Transaction } from '@study/server';
import { parseTheme } from '@study/theme';

import { ThemeSelectionStore, ThemeStore } from '#server/features/themes/store/index';

function parse(json: string) {
  try {
    return parseTheme(json);
  } catch (error) {
    throw new StudyError('invalid_input', 'Invalid theme file', { cause: error });
  }
}

const save = (tx: Transaction, json: string, replace: boolean) =>
  tx.store(ThemeStore).saveTheme({ theme: parse(json), replace });

export function themeOperations() {
  return {
    theme: storeOperation(ThemeStore, 'theme'),
    themes: storeOperation(ThemeStore, 'themes'),
    selectedTheme: atomic((tx) => tx.store(ThemeSelectionStore).selection(undefined).selected),
    importTheme: atomic((tx, { json }: { json: string }) => save(tx, json, false)),
    saveTheme: atomic((tx, { json }: { json: string }) => save(tx, json, true)),
    deleteTheme: atomic((tx, { id }: { id: string }) => {
      tx.store(ThemeStore).deleteTheme(id);

      const selected = tx.store(ThemeSelectionStore);

      if (selected.selection(undefined).selected === id) selected.setSelection(null);
    }),
    selectTheme: atomic((tx, { id }: { id: string | null }) => {
      if (id !== null) tx.store(ThemeStore).theme(id);

      tx.store(ThemeSelectionStore).setSelection(id);
    })
  };
}
