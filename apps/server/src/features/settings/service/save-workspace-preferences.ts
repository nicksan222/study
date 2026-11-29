/** @file Validates and writes the settings operation saveWorkspacePreferences. */

import { workspacePreferencesSchema } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';

export const saveWorkspacePreferences = validatedMutation({
  input: workspacePreferencesSchema,
  message: 'Invalid workspace preferences',
  write: (tx, input) => {
    tx.store(SettingsStore).saveWorkspacePreferences(input);

    return {};
  }
});
