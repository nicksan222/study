/** @file Owns preferences within this feature. */

import type { AppSettings, JsonValue } from '@study/contracts';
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

export type Preferences = Record<string, JsonValue>;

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
export const quizSettingsInTransaction = (tx: Transaction) => {
  const v = tx.store(SettingsStore).preference('quiz');
  const resolved = { ...defaultQuizSettings, ...v };

  return Schema.is(quizSettingsSchema)(resolved) ? resolved : defaultQuizSettings;
};

/** The workspace preferences inside a caller-owned transaction. */
export const workspacePreferencesInTransaction = (tx: Transaction) => {
  const v = tx.store(SettingsStore).preference('workspace');
  const resolved = { ...defaultWorkspacePreferences, ...v };

  return Schema.is(workspacePreferencesSchema)(resolved) ? resolved : defaultWorkspacePreferences;
};

/** The review policy inside a caller-owned transaction. */
export const reviewSettingsInTransaction = (tx: Transaction) => {
  const v = tx.store(SettingsStore).preference('review');

  return { newCardsPerDay: typeof v.newCardsPerDay === 'number' ? v.newCardsPerDay : 20 };
};

export function settingsPreferenceOperations() {
  return {
    voiceSettings: atomic((tx) => {
      const v = tx.store(SettingsStore).preference('voice');
      const resolved = { ...defaultVoiceSettings, ...v };

      return Schema.is(voiceSettingsSchema)(resolved) ? resolved : defaultVoiceSettings;
    }),
    saveVoiceSettings: validatedMutation({
      input: voiceSettingsPatchSchema,
      message: 'Invalid voice settings',
      write: (tx, input) => {
        tx.store(SettingsStore).saveVoiceSettings(input);

        return {};
      }
    }),
    agentRules: atomic((tx) => {
      const values = tx.store(SettingsStore).preference('agent-rules');
      const resolved = { ...defaultAgentRules, ...values };

      return Schema.is(agentRulesSchema)(resolved) ? resolved : defaultAgentRules;
    }),
    saveAgentRules: validatedMutation({
      input: agentRulesSchema,
      message: 'Invalid agent rules',
      write: (tx, input) => {
        tx.store(SettingsStore).saveAgentRules(input);

        return {};
      }
    }),
    quizSettings: atomic(quizSettingsInTransaction),
    saveQuizSettings: validatedMutation({
      input: quizSettingsSchema,
      message: 'Invalid quiz settings',
      write: (tx, input) => {
        tx.store(SettingsStore).saveQuizSettings(input);

        return {};
      }
    }),
    workspacePreferences: atomic(workspacePreferencesInTransaction),
    saveWorkspacePreferences: validatedMutation({
      input: workspacePreferencesSchema,
      message: 'Invalid workspace preferences',
      write: (tx, input) => {
        tx.store(SettingsStore).saveWorkspacePreferences(input);

        return {};
      }
    }),
    concurrencySettings: atomic((tx) => {
      const v = tx.store(SettingsStore).preference('concurrency');
      const resolved = { ...defaultConcurrencySettings, ...v };

      return Schema.is(concurrencySettingsSchema)(resolved) ? resolved : defaultConcurrencySettings;
    }),
    saveConcurrencySettings: validatedMutation({
      input: concurrencySettingsSchema,
      message: 'Invalid concurrency settings',
      write: (tx, input) => {
        tx.store(SettingsStore).saveConcurrencySettings(input);

        return {};
      }
    }),
    appearancePreferences: atomic((tx) => {
      const v = tx.store(SettingsStore).preference('appearance');
      const resolved = { ...defaultAppearancePreferences, ...v };

      return Schema.is(appearancePreferencesSchema)(resolved)
        ? resolved
        : defaultAppearancePreferences;
    }),
    saveAppearancePreferences: validatedMutation({
      input: appearancePreferencesPatchSchema,
      message: 'Invalid appearance preferences',
      write: (tx, input) => {
        tx.store(SettingsStore).saveAppearancePreferences(input);

        return {};
      }
    }),
    appSettings: atomic((tx) => appSettings(tx.store(SettingsStore).preference('app'))),
    materialSettings: atomic((tx) => ({
      sift: tx.store(SettingsStore).preference('material').sift !== false
    })),
    reviewSettings: atomic(reviewSettingsInTransaction),
    saveAppSettings: validatedMutation({
      input: appSettingsSchema,
      message: 'Invalid settings',
      write: (tx, input) => {
        tx.store(SettingsStore).saveAppSettings(input);

        return {};
      }
    }),
    saveMaterialSettings: validatedMutation({
      input: materialSettingsSchema,
      message: 'Invalid settings',
      write: (tx, input) => {
        tx.store(SettingsStore).saveMaterialSettings(input);

        return {};
      }
    }),
    saveReviewSettings: validatedMutation({
      input: reviewSettingsSchema,
      message: 'Invalid settings',
      write: (tx, input) => {
        tx.store(SettingsStore).saveReviewSettings(input);

        return {};
      }
    }),
    language: atomic(appLanguage)
  };
}
