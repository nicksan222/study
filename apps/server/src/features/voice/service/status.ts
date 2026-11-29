/** @file Reports persisted model readiness and the current installation identity. */

import { normalizeError } from '@study/server';
import { Effect } from 'effect';

import { speechRecognitionStrategies } from './strategy.ts';
import type { VoiceLifecycle } from './voice-lifecycle.ts';

export function status(state: VoiceLifecycle) {
  return Effect.gen(function* () {
    yield* state.available;

    const current = state.installation;
    const snapshot = yield* Effect.tryPromise({
      try: () => state.models.status(),
      catch: normalizeError
    });

    const modelId = state.strategy.model.id;
    const models = speechRecognitionStrategies.map(({ model }) => model);

    if (snapshot.state === 'downloading' && current && state.installation === current)
      return { ...snapshot, installationId: current.id, modelId, models };

    return { ...snapshot, modelId, models };
  });
}
