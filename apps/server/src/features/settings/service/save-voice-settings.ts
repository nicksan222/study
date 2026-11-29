/** @file Validates and writes the settings operation saveVoiceSettings. */

import { voiceSettingsPatchSchema } from '@study/contracts';
import { validatedMutation } from '@study/server';

import { SettingsStore } from '#server/features/settings/store/index';

export const saveVoiceSettings = validatedMutation({
  input: voiceSettingsPatchSchema,
  message: 'Invalid voice settings',
  write: (tx, input) => {
    tx.store(SettingsStore).saveVoiceSettings(input);

    return {};
  }
});
