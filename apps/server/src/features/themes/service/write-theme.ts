/** @file Validates theme files and saves them in the catalog. */

import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';
import { parseTheme } from '@study/theme';
import { Effect } from 'effect';

import { ThemeStore } from '#server/features/themes/store/index';

export function writeTheme(json: string, replace: boolean) {
  return Effect.try({
    try: () => parseTheme(json),
    catch: (error) => new StudyError('invalid_input', 'Invalid theme file', { cause: error })
  }).pipe(
    Effect.flatMap((theme) =>
      transaction((tx) => tx.store(ThemeStore).saveTheme({ theme, replace }))
    )
  );
}
