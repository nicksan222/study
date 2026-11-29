/** @file Retains exclusive access to speech assets until removal finishes. */

import { normalizeError } from '@study/server';
import { Effect } from 'effect';

import type { VoiceLifecycle } from './voice-lifecycle.ts';
import { exclusive } from './voice-lifecycle.ts';

export function remove(state: VoiceLifecycle) {
  const removal = Effect.tryPromise({
    try: () => {
      state.removal = state.models.remove();

      return state.removal;
    },
    catch: normalizeError
  }).pipe(
    Effect.uninterruptible,
    Effect.ensuring(
      Effect.sync(() => {
        state.removal = undefined;
      })
    ),
    Effect.as({})
  );

  return exclusive(state, 'removing', removal);
}
