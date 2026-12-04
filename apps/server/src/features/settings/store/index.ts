/** @file Settings row access; its writes refresh live queries on `settings`. */

import { defineStore } from '@study/server';

import { makeCatalogRows } from './catalog.ts';
import { makePreferenceRows } from './preferences.ts';

export const SettingsStore = defineStore('settings', makePreferenceRows, makeCatalogRows);
