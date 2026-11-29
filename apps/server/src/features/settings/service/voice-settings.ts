/** @file Resolves the settings read voiceSettings. */

import { defaultVoiceSettings, voiceSettingsSchema } from '@study/contracts';
import { Effect, Schema } from 'effect';

import type { PreferenceRead } from './preferences.ts';

export function voiceSettings(preference: PreferenceRead) {
  return () =>
    preference('voice').pipe(
      Effect.map((v) => {
        const resolved = { ...defaultVoiceSettings, ...v };

        return Schema.is(voiceSettingsSchema)(resolved) ? resolved : defaultVoiceSettings;
      })
    );
}
