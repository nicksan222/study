/** @file Starts a single speech download and joins its cleanup on interruption. */

import { voiceInstallationIdSchema } from '@study/contracts';
import { normalizeError } from '@study/server';
import { Effect } from 'effect';

import { settleInstallation } from './cancel-install.ts';
import type { VoiceLifecycle } from './voice-lifecycle.ts';
import { exclusive } from './voice-lifecycle.ts';

export function install(state: VoiceLifecycle) {
  const download = Effect.tryPromise({
    try: (signal) => {
      const id = voiceInstallationIdSchema.make(crypto.randomUUID());
      const controller = new AbortController();
      const cancellation = AbortSignal.any([signal, controller.signal, state.shutdown.signal]);
      const finished = state.models.install(cancellation);

      state.installation = { id, controller, finished };

      return finished;
    },
    catch: normalizeError
  }).pipe(
    Effect.onInterrupt(() => settleInstallation(state)),
    Effect.ensuring(
      Effect.sync(() => {
        state.installation = undefined;
      })
    ),
    Effect.as({})
  );

  return exclusive(state, 'installing', download);
}
