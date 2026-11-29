/** @file Loads the saved model settings and resolves their defaults. */

import { Effect } from 'effect';

import { resolveLlmSettings } from './models.ts';
import type { PreferenceRead } from './preferences.ts';

export function llmSettings(preference: PreferenceRead) {
  return () => preference('llm').pipe(Effect.map(resolveLlmSettings));
}
