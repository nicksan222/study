/** @file Names the read capabilities shared by settings operations. */

import type { JsonValue } from '@study/contracts';
import type { useStore } from '@study/server';
import type { Effect } from 'effect';

import type { SettingsStore } from '#server/features/settings/store/index';

export type Preferences = Record<string, JsonValue>;

export type PreferenceRead = Effect.Success<
  ReturnType<typeof useStore<typeof SettingsStore>>
>['preference'];
