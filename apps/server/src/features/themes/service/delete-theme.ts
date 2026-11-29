/** @file Deletes a theme and clears its selection in the same transaction. */

import { transaction } from '@study/server';

import { ThemeSelectionStore, ThemeStore } from '#server/features/themes/store/index';

export function deleteTheme({ id }: { id: string }) {
  return transaction((tx) => {
    tx.store(ThemeStore).deleteTheme(id);

    const selected = tx.store(ThemeSelectionStore);

    if (selected.selection(undefined).selected === id) selected.setSelection(null);
  });
}
