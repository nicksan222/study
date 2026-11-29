/** @file Resolves the settings read appSettings. */

import type { AppSettings } from '@study/contracts';
import { Appearance, Language } from '@study/contracts';
import { Effect } from 'effect';

import type { PreferenceRead, Preferences } from './preferences.ts';

const resolveAppSettings = (v: Preferences): AppSettings => ({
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

export function appSettings(preference: PreferenceRead) {
  return () => preference('app').pipe(Effect.map(resolveAppSettings));
}
