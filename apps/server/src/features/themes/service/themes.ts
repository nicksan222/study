/** @file Owns themes within this feature. */

import type { themePageInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { atomic } from '@study/server';
import type { Transaction } from '@study/server';
import { parseTheme, serializeTheme } from '@study/theme';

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
    theme: atomic((tx, id: string) => tx.store(ThemeStore).theme(id)),
    findTheme: atomic((tx, id: string) => tx.store(ThemeStore).findTheme(id)),
    themes: atomic((tx, input: typeof themePageInputSchema.Type) => {
      const themes = tx.store(ThemeStore);
      const items = themes.themes(input);
      const last = items.at(-1);
      const more =
        last && items.length === input.limit
          ? themes.themes({ ...input, limit: 1, before: last.id })
          : [];

      return { items, next: more.length && last ? last.id : null };
    }),
    selectedTheme: atomic((tx) => tx.store(ThemeSelectionStore).selection(undefined).selected),
    exportTheme: atomic((tx, { id }: { id: string }) =>
      serializeTheme(tx.store(ThemeStore).theme(id))
    ),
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
