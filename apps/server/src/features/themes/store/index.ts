/** @file Theme row access; its writes refresh live queries on `themes`. */

import { defineStore } from '@study/server';
import type { BoundStore } from '@study/server';

import { makeSelectionRows } from './selection.ts';
import { makeThemeRows } from './themes.ts';

export const ThemeStore = defineStore('themes', makeThemeRows, makeSelectionRows);

export type ThemeStore = BoundStore<typeof ThemeStore>;
