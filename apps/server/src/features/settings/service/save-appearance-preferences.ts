/** @file Validates and writes the settings operation saveAppearancePreferences. */

import { appearancePreferencesPatchSchema } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';

export const saveAppearancePreferences = validatedMutation({
  input: appearancePreferencesPatchSchema,
  message: 'Invalid appearance preferences',
  write: (tx, input) => {
    tx.store(SettingsStore).saveAppearancePreferences(input);

    return {};
  }
});
