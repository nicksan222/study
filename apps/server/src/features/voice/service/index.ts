/** @file Owns explicit speech installation, exclusion between model operations and cancellable dictation. */
import { BunFileSystem } from '@effect/platform-bun';
import { StudyError, dictationInputSchema, voiceInstallationIdSchema } from '@study/contracts';
import type { VoiceInstallationId } from '@study/contracts';
import {
  VoiceModels,
  VoiceRuntime,
  defineService,
  normalizeError,
  waitingFor
} from '@study/server';
import { Effect, FileSystem, Schema } from 'effect';

import { Settings } from '#server/features/settings/index';

import {
  selectSpeechRecognitionStrategy,
  speechModelDirectory,
  speechRecognitionStrategies
} from './strategy.ts';

export const Voice = defineService('study/Voice', function* () {
  const runtime = yield* VoiceRuntime;
  const fs = yield* Effect.provide(FileSystem.FileSystem, BunFileSystem.layer);
  const strategy = yield* Effect.try({
    try: () => selectSpeechRecognitionStrategy(runtime.modelId),
    catch: normalizeError
  });

  if (runtime.assets && !runtime.transcribe)
    return yield* Effect.fail(
      new StudyError('invalid_input', 'Speech asset overrides require a recognition adapter')
    );

  const models = new VoiceModels(
    speechModelDirectory(runtime.directory ?? '', strategy),
    fs,
    runtime.assets ?? strategy.assets,
    runtime.fetch
  );
  const shutdown = new AbortController();
  let active: 'installing' | 'removing' | 'transcribing' | undefined;
  let installation:
    | { id: VoiceInstallationId; controller: AbortController; finished: Promise<void> }
    | undefined;
  let inference: Promise<{ text: string }> | undefined;
  let removal: Promise<void> | undefined;
  const unavailable = runtime.directory
    ? undefined
    : new StudyError('unsupported', 'Local dictation needs a persistent application directory');

  async function stopInstallation(installationId?: VoiceInstallationId) {
    const current = installation;

    if (!current || (installationId !== undefined && current.id !== installationId)) return;

    current.controller.abort();

    try {
      await current.finished;
    } catch (error) {
      const failure = normalizeError(error);

      if (failure.kind === 'cancelled') return;

      throw failure;
    }

    throw new StudyError('invalid_input', 'Speech model is already installed');
  }

  const settled = (promise: Promise<unknown> | undefined) =>
    promise?.then(
      () => undefined,
      () => undefined
    );

  /** Wait for native work to stop; its outcome belongs to the operation that started it. */
  const settle = (work: () => Promise<unknown> | undefined) =>
    Effect.asVoid(
      Effect.exit(Effect.tryPromise({ try: async () => work(), catch: normalizeError }))
    );

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => shutdown.abort()).pipe(
      Effect.andThen(settle(() => stopInstallation())),
      Effect.andThen(settle(() => inference)),
      Effect.andThen(settle(() => removal))
    )
  );

  const waiting = yield* waitingFor({ settings: Settings, sleep: Effect.sleep });

  /** Run `work` while no other model operation runs; the claim lasts until `work` settles. */
  async function exclusive<T>(kind: NonNullable<typeof active>, work: () => Promise<T>) {
    if (unavailable) throw unavailable;

    if (active) throw new StudyError('invalid_input', 'Speech models are in use');

    active = kind;

    try {
      return await work();
    } finally {
      active = undefined;
    }
  }

  return {
    status: waiting(async () => {
      if (unavailable) throw unavailable;

      const current = installation;
      const snapshot = await models.status();
      const status =
        snapshot.state === 'downloading' && current && installation === current
          ? { ...snapshot, installationId: current.id }
          : snapshot;

      return {
        ...status,
        modelId: strategy.model.id,
        models: speechRecognitionStrategies.map(({ model }) => model)
      };
    }),
    install: waiting(({ signal }) =>
      exclusive('installing', async () => {
        const id = voiceInstallationIdSchema.make(crypto.randomUUID());
        const controller = new AbortController();
        const finished = models.install(
          AbortSignal.any([signal, controller.signal, shutdown.signal])
        );

        installation = { id, controller, finished };

        try {
          await finished;
        } finally {
          installation = undefined;
        }

        return {};
      })
    ),
    cancelInstall: waiting(async (_context, installationId: VoiceInstallationId) => {
      await stopInstallation(installationId);

      return {};
    }),
    remove: waiting(() =>
      exclusive('removing', async () => {
        const running = models.remove();

        removal = running;

        try {
          await running;
        } finally {
          removal = undefined;
        }

        return {};
      })
    ),
    transcribe: waiting(({ settings, sleep, signal }, input: typeof dictationInputSchema.Type) =>
      exclusive('transcribing', async () => {
        let decoded: typeof dictationInputSchema.Type;

        try {
          decoded = Schema.decodeUnknownSync(dictationInputSchema)(input);
        } catch {
          throw new StudyError('invalid_input', 'Invalid dictation audio');
        }

        const status = await models.status();

        if (status.state !== 'ready')
          throw new StudyError('model_unavailable', 'Install speech recognition in Voice settings');

        const preferences = await settings.voiceSettings();
        const timeout = new AbortController();
        const running = (runtime.transcribe ?? strategy.recognize)(
          {
            ...decoded,
            assetPath: (index) => models.path(index),
            filterSilence: preferences.filterSilence,
            denoise: preferences.denoise ?? false
          },
          AbortSignal.any([signal, timeout.signal, shutdown.signal])
        );

        inference = running;

        try {
          const result = await Promise.race([running, sleep('2 minutes')]);

          if (result) return result;

          timeout.abort();

          throw new StudyError('cancelled', 'Speech recognition timed out');
        } finally {
          // Native recognition must stop before another model operation may start.
          await settled(running);
          inference = undefined;
        }
      })
    )
  };
});
