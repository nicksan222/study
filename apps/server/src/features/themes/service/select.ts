/** @file Selects a theme, or the default theme with `null`. */

import type { ThemeStore } from '#server/features/themes/store/index';

export const selectTheme = (store: ThemeStore, { id }: { id: string | null }) => {
  if (id !== null) store.get(id);

  store.select(id);
};
