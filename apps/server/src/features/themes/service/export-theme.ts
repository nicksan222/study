/** @file Serializes a theme for export. */

import { serializeTheme } from '@study/theme';
import { Effect } from 'effect';

import type { ThemeReads } from './theme-reads.ts';

export function exportTheme(read: ThemeReads['theme']) {
  return ({ id }: { id: string }) => read(id).pipe(Effect.map(serializeTheme));
}
