/** @file Owns model-operation exclusion, in-flight resources, and shutdown ordering. */

import { BunFileSystem } from '@effect/platform-bun';
import { StudyError } from '@study/contracts';
import { VoiceModels, VoiceRuntime, normalizeError } from '@study/server';
import { Effect, FileSystem } from 'effect';

import type { InstallationState } from './cancel-install.ts';
import { settleInstallation } from './cancel-install.ts';
import type { SpeechRecognitionStrategy } from './strategy.ts';
import { selectSpeechRecognitionStrategy, speechModelDirectory } from './strategy.ts';

type Operation = 'installing' | 'removing' | 'transcribing';

export interface VoiceLifecycle extends InstallationState {
  readonly models: VoiceModels;
  readonly runtime: VoiceRuntime['Service'];
  readonly strategy: SpeechRecognitionStrategy;
  readonly shutdown: AbortController;
  readonly available: Effect.Effect<void, StudyError>;
  active?: Operation;
  inference?: Promise<{ text: string }>;
  removal?: Promise<void>;
}

export function* makeVoiceLifecycle() {
  const runtime = yield* VoiceRuntime;
  const fs = yield* FileSystem.FileSystem.pipe(Effect.provide(BunFileSystem.layer));
  const strategy = yield* Effect.try({
    try: () => selectSpeechRecognitionStrategy(runtime.modelId),
    catch: normalizeError
  });

  if (runtime.assets && !runtime.transcribe)
    return yield* Effect.fail(
      new StudyError('invalid_input', 'Speech asset overrides require a recognition adapter')
    );

  const state: VoiceLifecycle = {
    models: new VoiceModels(
      speechModelDirectory(runtime.directory ?? '', strategy),
      fs,
      runtime.assets ?? strategy.assets,
      runtime.fetch
    ),
    runtime,
    strategy,
    shutdown: new AbortController(),
    available: runtime.directory
      ? Effect.void
      : Effect.fail(
          new StudyError('unsupported', 'Local dictation needs a persistent application directory')
        )
  };

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => state.shutdown.abort()).pipe(
      Effect.andThen(settleInstallation(state)),
      Effect.andThen(awaitOperation(() => state.inference)),
      Effect.andThen(awaitOperation(() => state.removal))
    )
  );

  return state;
}

export function awaitOperation(pending: () => Promise<unknown> | undefined) {
  return Effect.suspend(() => {
    const current = pending();

    if (!current) return Effect.void;

    return Effect.tryPromise({ try: () => current, catch: normalizeError }).pipe(
      Effect.exit,
      Effect.asVoid
    );
  });
}

export function exclusive<A, E, R>(
  state: VoiceLifecycle,
  kind: Operation,
  work: Effect.Effect<A, E, R>
) {
  return Effect.uninterruptibleMask(
    Effect.fnUntraced(function* (restore) {
      yield* state.available;

      if (state.active)
        return yield* Effect.fail(new StudyError('invalid_input', 'Speech models are in use'));

      state.active = kind;

      return yield* restore(work).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            state.active = undefined;
          })
        )
      );
    })
  );
}
