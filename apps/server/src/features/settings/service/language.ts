/** @file Reads the application's language preference. */

import { Language } from '@study/contracts';
import type { Locale } from '@study/localization';
import { useStore } from '@study/server';
import type { Transaction } from '@study/server';
import { Effect } from 'effect';

import { SettingsStore } from '#server/features/settings/store/index';

import type { PreferenceRead, Preferences } from './preferences.ts';

function resolveLanguage(preferences: Preferences): Locale {
  return preferences.language === Language.ITALIAN ? 'italian' : 'english';
}

export function language() {
  return useStore(SettingsStore).pipe(
    Effect.flatMap((store) => store.preference('app')),
    Effect.map(resolveLanguage)
  );
}

export function readLanguage(tx: Transaction) {
  return resolveLanguage(tx.store(SettingsStore).preference('app'));
}

export function boundLanguage(preference: PreferenceRead) {
  return () => preference('app').pipe(Effect.map(resolveLanguage));
}
