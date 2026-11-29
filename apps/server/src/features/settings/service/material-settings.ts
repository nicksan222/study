/** @file Resolves the settings read materialSettings. */

import { Effect } from 'effect';

import type { PreferenceRead } from './preferences.ts';

export function materialSettings(preference: PreferenceRead) {
  return () => preference('material').pipe(Effect.map((v) => ({ sift: v.sift !== false })));
}
