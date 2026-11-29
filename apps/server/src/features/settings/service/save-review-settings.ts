/** @file Validates and writes the settings operation saveReviewSettings. */

import { reviewSettingsSchema } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';

export const saveReviewSettings = validatedMutation({
  input: reviewSettingsSchema,
  message: 'Invalid settings',
  write: (tx, input) => {
    tx.store(SettingsStore).saveReviewSettings(input);

    return {};
  }
});
