/** @file Composes voice operations over one scoped speech lifecycle. */

import type { VoiceInstallationId } from '@study/contracts';
import { defineService } from '@study/server';

import { Settings } from '#server/features/settings/index';

import { cancelInstall } from './cancel-install.ts';
import { install } from './install.ts';
import { remove } from './remove.ts';
import { status } from './status.ts';
import { makeTranscribe } from './transcribe.ts';
import { makeVoiceLifecycle } from './voice-lifecycle.ts';

export const Voice = defineService('study/Voice', function* () {
  const settings = yield* Settings;
  const state = yield* makeVoiceLifecycle();

  return {
    status: () => status(state),
    install: () => install(state),
    cancelInstall: (installationId: VoiceInstallationId) => cancelInstall(state, installationId),
    remove: () => remove(state),
    transcribe: makeTranscribe(state, settings)
  };
});
