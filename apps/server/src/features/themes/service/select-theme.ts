/** @file Changes the selected theme after confirming that it exists. */

import { transaction } from '@study/server';

import { ThemeSelectionStore, ThemeStore } from '#server/features/themes/store/index';

export function selectTheme({ id }: { id: string | null }) {
  return transaction((tx) => {
    if (id !== null) tx.store(ThemeStore).theme(id);

    tx.store(ThemeSelectionStore).setSelection(id);
  });
}
