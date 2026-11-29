/** @file Runs cancellable recognition against installed assets and persisted preferences. */

import { StudyError, dictationInputSchema } from '@study/contracts';
import { normalizeError } from '@study/server';
import { Effect, Schema } from 'effect';

import type { Settings } from '#server/features/settings/index';

import type { VoiceLifecycle } from './voice-lifecycle.ts';
import { awaitOperation, exclusive } from './voice-lifecycle.ts';

export function makeTranscribe(
  state: VoiceLifecycle,
  settings: Pick<(typeof Settings)['Service'], 'voiceSettings'>
) {
  return (input: typeof dictationInputSchema.Type) =>
    exclusive(
      state,
      'transcribing',
      Effect.gen(function* () {
        const decoded = yield* Effect.try({
          try: () => Schema.decodeUnknownSync(dictationInputSchema)(input),
          catch: () => new StudyError('invalid_input', 'Invalid dictation audio')
        });
        const status = yield* Effect.tryPromise({
          try: () => state.models.status(),
          catch: normalizeError
        });

        if (status.state !== 'ready')
          return yield* Effect.fail(
            new StudyError('model_unavailable', 'Install speech recognition in Voice settings')
          );

        const preferences = yield* settings.voiceSettings();

        return yield* Effect.tryPromise({
          try: (signal) => {
            state.inference = (state.runtime.transcribe ?? state.strategy.recognize)(
              {
                ...decoded,
                assetPath: (index) => state.models.path(index),
                filterSilence: preferences.filterSilence,
                denoise: preferences.denoise ?? false
              },
              AbortSignal.any([signal, state.shutdown.signal])
            );

            return state.inference;
          },
          catch: normalizeError
        }).pipe(
          Effect.onInterrupt(() => awaitOperation(() => state.inference)),
          Effect.ensuring(
            Effect.sync(() => {
              state.inference = undefined;
            })
          ),
          Effect.timeoutOrElse({
            duration: '2 minutes',
            orElse: () => Effect.fail(new StudyError('cancelled', 'Speech recognition timed out'))
          })
        );
      })
    );
}
