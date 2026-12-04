/** @file Reads the theme catalog and the selected theme. */

import type { ThemePageInput } from '@study/contracts';

import type { ThemeStore } from '#server/features/themes/store/index';

export const theme = (store: ThemeStore, id: string) => store.get(id);

export const themes = (store: ThemeStore, page: ThemePageInput) => store.page(page);

export const selectedTheme = (store: ThemeStore) => store.selected();
