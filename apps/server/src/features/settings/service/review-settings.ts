/** @file Resolves the settings read reviewSettings. */

import { Effect } from 'effect';

import type { PreferenceRead } from './preferences.ts';

export function reviewSettings(preference: PreferenceRead) {
  return () =>
    preference('review').pipe(
      Effect.map((v) => ({
        newCardsPerDay: typeof v.newCardsPerDay === 'number' ? v.newCardsPerDay : 20
      }))
    );
}
