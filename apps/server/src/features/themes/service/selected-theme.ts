/** @file Reads the selected desktop theme. */

import type { useStore } from '@study/server';
import { Effect } from 'effect';

import type { ThemeSelectionStore } from '#server/features/themes/store/index';

type Selection = Effect.Success<ReturnType<typeof useStore<typeof ThemeSelectionStore>>>;

export function selectedTheme(read: Selection['selection']) {
  return () => read(undefined).pipe(Effect.map((value) => value.selected));
}
