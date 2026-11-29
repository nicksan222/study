/** @file Validates and writes the settings operation saveConcurrencySettings. */

import { concurrencySettingsSchema } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';

export const saveConcurrencySettings = validatedMutation({
  input: concurrencySettingsSchema,
  message: 'Invalid concurrency settings',
  write: (tx, input) => {
    tx.store(SettingsStore).saveConcurrencySettings(input);

    return {};
  }
});
