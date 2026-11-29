/** @file Resolves the settings read appearancePreferences. */

import { appearancePreferencesSchema, defaultAppearancePreferences } from '@study/contracts';
import { Effect, Schema } from 'effect';

import type { PreferenceRead } from './preferences.ts';

export function appearancePreferences(preference: PreferenceRead) {
  return () =>
    preference('appearance').pipe(
      Effect.map((v) => {
        const resolved = { ...defaultAppearancePreferences, ...v };

        return Schema.is(appearancePreferencesSchema)(resolved)
          ? resolved
          : defaultAppearancePreferences;
      })
    );
}
