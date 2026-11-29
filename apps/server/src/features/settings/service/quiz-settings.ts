/** @file Resolves the settings read quizSettings. */

import { defaultQuizSettings, quizSettingsSchema } from '@study/contracts';
import { Effect, Schema } from 'effect';

import type { PreferenceRead } from './preferences.ts';

export function quizSettings(preference: PreferenceRead) {
  return () =>
    preference('quiz').pipe(
      Effect.map((v) => {
        const resolved = { ...defaultQuizSettings, ...v };

        return Schema.is(quizSettingsSchema)(resolved) ? resolved : defaultQuizSettings;
      })
    );
}
