/** @file The Themes service: its operations, each run in one transaction over the store. */

import { defineService } from '@study/server';

import { ThemeStore } from '#server/features/themes/store/index';

import * as read from './read.ts';
import * as save from './save.ts';
import * as select from './select.ts';

export const Themes = defineService(
  'study/Themes',
  ThemeStore,
  { ...read, ...save, ...select },
  { validateBackup: (store: ThemeStore) => store.validate() }
);
