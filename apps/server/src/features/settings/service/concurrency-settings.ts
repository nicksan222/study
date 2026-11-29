/** @file Resolves the settings read concurrencySettings. */

import { concurrencySettingsSchema, defaultConcurrencySettings } from '@study/contracts';
import { Effect, Schema } from 'effect';

import type { PreferenceRead } from './preferences.ts';

export function concurrencySettings(preference: PreferenceRead) {
  return () =>
    preference('concurrency').pipe(
      Effect.map((v) => {
        const resolved = { ...defaultConcurrencySettings, ...v };

        return Schema.is(concurrencySettingsSchema)(resolved)
          ? resolved
          : defaultConcurrencySettings;
      })
    );
}
