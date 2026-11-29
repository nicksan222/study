/** @file Validates and writes the settings operation saveAppSettings. */

import { appSettingsSchema } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';

export const saveAppSettings = validatedMutation({
  input: appSettingsSchema,
  message: 'Invalid settings',
  write: (tx, input) => {
    tx.store(SettingsStore).saveAppSettings(input);

    return {};
  }
});
