/** @file Loads and validates the workspace preferences in either read context. */

import { defaultWorkspacePreferences, workspacePreferencesSchema } from '@study/contracts';
import { useStore } from '@study/server';
import type { Transaction } from '@study/server';
import { Effect, Schema } from 'effect';

import { SettingsStore } from '#server/features/settings/store/index';

import type { Preferences } from './preferences.ts';

function resolveWorkspacePreferences(preferences: Preferences) {
  const resolved = { ...defaultWorkspacePreferences, ...preferences };

  return Schema.is(workspacePreferencesSchema)(resolved) ? resolved : defaultWorkspacePreferences;
}

export function readWorkspacePreferences(tx: Transaction) {
  return resolveWorkspacePreferences(tx.store(SettingsStore).preference('workspace'));
}

export function workspacePreferences() {
  return useStore(SettingsStore).pipe(
    Effect.flatMap((store) => store.preference('workspace')),
    Effect.map(resolveWorkspacePreferences)
  );
}
