/** @file Validates and writes the settings operation saveMaterialSettings. */

import { materialSettingsSchema } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';

export const saveMaterialSettings = validatedMutation({
  input: materialSettingsSchema,
  message: 'Invalid settings',
  write: (tx, input) => {
    tx.store(SettingsStore).saveMaterialSettings(input);

    return {};
  }
});
