/** @file Paginates the theme catalog by identifier. */

import type { themePageInputSchema } from '@study/contracts';
import { pageById } from '@study/server';

import type { ThemeReads } from './theme-reads.ts';

export function listThemes(read: ThemeReads['themes']) {
  return (input: typeof themePageInputSchema.Type) => pageById(read, input);
}
