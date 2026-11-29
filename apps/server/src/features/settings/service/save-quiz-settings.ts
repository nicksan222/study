/** @file Validates and writes the settings operation saveQuizSettings. */

import { quizSettingsSchema } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';

export const saveQuizSettings = validatedMutation({
  input: quizSettingsSchema,
  message: 'Invalid quiz settings',
  write: (tx, input) => {
    tx.store(SettingsStore).saveQuizSettings(input);

    return {};
  }
});
