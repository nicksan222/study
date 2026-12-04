/** @file Reads saved preference scopes over their defaults and validates preference saves. */

import type { AppSettings } from '@study/contracts';
import {
  voiceSettingsSchema,
  voiceSettingsPatchSchema,
  defaultVoiceSettings,
  Appearance,
  Language,
  agentRulesSchema,
  appSettingsSchema,
  appearancePreferencesSchema,
  appearancePreferencesPatchSchema,
  concurrencySettingsSchema,
  defaultAgentRules,
  defaultAppearancePreferences,
  defaultConcurrencySettings,
  defaultQuizSettings,
  defaultWorkspacePreferences,
  materialSettingsSchema,
  quizSettingsSchema,
  reviewSettingsSchema,
  workspacePreferencesSchema
} from '@study/contracts';
import { atomic, validatedMutation } from '@study/server';
import type { Transaction } from '@study/server';
import { Schema } from 'effect';

import { SettingsStore } from '#server/features/settings/store/index';
import type { PreferenceScope, Preferences } from '#server/features/settings/store/preferences';

/** Saved values merged over the defaults, or the defaults when the merge is no longer valid. */
const stored =
  <S extends Schema.Constraint>(scope: PreferenceScope, schema: S, defaults: S['Type'] & object) =>
  (tx: Transaction): S['Type'] => {
    const resolved = { ...defaults, ...tx.store(SettingsStore).preference(scope) };

    return Schema.is(schema)(resolved) ? resolved : defaults;
  };

/** Validate a preference save before writing it in its own transaction. */
const saved = <S extends Schema.Constraint>(
  input: S,
  message: string,
  write: (tx: Transaction, value: S['Type']) => void
) =>
  validatedMutation({
    input,
    message,
    write: (tx, value) => {
      write(tx, value);

      return {};
    }
  });

const appSettings = (v: Preferences): AppSettings => ({
  language: v.language === Language.ITALIAN ? Language.ITALIAN : Language.ENGLISH,
  appearance:
    v.appearance === Appearance.SYSTEM
      ? Appearance.SYSTEM
      : v.appearance === Appearance.LIGHT
        ? Appearance.LIGHT
        : Appearance.DARK,
  zoomPercent: typeof v.zoomPercent === 'number' ? v.zoomPercent : 100,
  onboarded: v.onboarded === true
});

/** The app language inside a caller-owned transaction. */
export const appLanguage = (tx: Transaction) =>
  appSettings(tx.store(SettingsStore).preference('app')).language === Language.ITALIAN
    ? ('italian' as const)
    : ('english' as const);

/** The quiz settings inside a caller-owned transaction. */
export const quizSettingsInTransaction = stored('quiz', quizSettingsSchema, defaultQuizSettings);

/** The workspace preferences inside a caller-owned transaction. */
export const workspacePreferencesInTransaction = stored(
  'workspace',
  workspacePreferencesSchema,
  defaultWorkspacePreferences
);

/** The review policy inside a caller-owned transaction. */
export const reviewSettingsInTransaction = (tx: Transaction) => {
  const v = tx.store(SettingsStore).preference('review');

  return { newCardsPerDay: typeof v.newCardsPerDay === 'number' ? v.newCardsPerDay : 20 };
};

export function settingsPreferenceOperations() {
  return {
    voiceSettings: atomic(stored('voice', voiceSettingsSchema, defaultVoiceSettings)),
    saveVoiceSettings: saved(voiceSettingsPatchSchema, 'Invalid voice settings', (tx, v) =>
      tx.store(SettingsStore).patchPreferences('voice', v)
    ),
    agentRules: atomic(stored('agent-rules', agentRulesSchema, defaultAgentRules)),
    saveAgentRules: saved(agentRulesSchema, 'Invalid agent rules', (tx, v) =>
      tx.store(SettingsStore).replacePreferences('agent-rules', v)
    ),
    quizSettings: atomic(quizSettingsInTransaction),
    saveQuizSettings: saved(quizSettingsSchema, 'Invalid quiz settings', (tx, v) =>
      tx.store(SettingsStore).replacePreferences('quiz', v)
    ),
    workspacePreferences: atomic(workspacePreferencesInTransaction),
    saveWorkspacePreferences: saved(
      workspacePreferencesSchema,
      'Invalid workspace preferences',
      (tx, v) => tx.store(SettingsStore).replacePreferences('workspace', v)
    ),
    concurrencySettings: atomic(
      stored('concurrency', concurrencySettingsSchema, defaultConcurrencySettings)
    ),
    saveConcurrencySettings: saved(
      concurrencySettingsSchema,
      'Invalid concurrency settings',
      (tx, v) => tx.store(SettingsStore).replacePreferences('concurrency', v)
    ),
    appearancePreferences: atomic(
      stored('appearance', appearancePreferencesSchema, defaultAppearancePreferences)
    ),
    saveAppearancePreferences: saved(
      appearancePreferencesPatchSchema,
      'Invalid appearance preferences',
      (tx, v) => tx.store(SettingsStore).patchPreferences('appearance', v)
    ),
    appSettings: atomic((tx) => appSettings(tx.store(SettingsStore).preference('app'))),
    materialSettings: atomic((tx) => ({
      sift: tx.store(SettingsStore).preference('material').sift !== false
    })),
    reviewSettings: atomic(reviewSettingsInTransaction),
    saveAppSettings: saved(appSettingsSchema, 'Invalid settings', (tx, v) =>
      tx.store(SettingsStore).replacePreferences('app', v)
    ),
    saveMaterialSettings: saved(materialSettingsSchema, 'Invalid settings', (tx, v) =>
      tx.store(SettingsStore).replacePreferences('material', v)
    ),
    saveReviewSettings: saved(reviewSettingsSchema, 'Invalid settings', (tx, v) =>
      tx.store(SettingsStore).replacePreferences('review', v)
    ),
    language: atomic(appLanguage)
  };
}
