import { StudyError } from '@study/contracts';
import { promisified, VoiceModels } from '@study/server';
import { test } from '@study/testing';
import { CryptoHasher } from 'bun';
import { Effect, Fiber } from 'effect';

import { Settings } from '#server/features/settings/index';
import { Voice } from '#server/features/voice/index';

const bytes = new Uint8Array([1, 2, 3]);

const assets = ['speech.gguf', 'vad.gguf'].map((filename) => ({
  filename,
  url: `https://example.test/${filename}`,
  size: bytes.length,
  sha256: new CryptoHasher('sha256').update(bytes).digest('hex')
}));

type Resources = test.server.Context['resources'];

/** A full app with the given voice runtime and its voice and settings services as promises. */
async function openVoice(
  resources: Resources,
  voice: NonNullable<Parameters<Resources['openApp']>[0]>['voice']
) {
  const app = await resources.openApp({ voice });
  const run = app.nativeRuntime.runPromise.bind(app.nativeRuntime);
  const bind = <S extends object>(service: S) =>
    promisified(service, (effect) => run(effect as Effect.Effect<never, unknown, never>));

  return {
    app,
    voice: bind(await run(Voice)),
    settings: bind(await run(Settings))
  };
}

function unexpectedRecognition(): Promise<never> {
  return Promise.reject(new Error('Unexpected speech recognition'));
}

test.server.stable(
  'rejects an explicitly configured unregistered speech model',
  async ({ resources, expect }) => {
    await expect(
      resources.openApp({ voice: { modelId: 'unregistered-decoder' } })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
  }
);

test.server.stable(
  'rejects asset overrides for native recognition before reporting model readiness',
  async ({ resources, expect }) => {
    await expect(
      resources.openApp({
        voice: { assets: assets.slice(0, 1), fetch: async () => new Response(bytes) }
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
  }
);

test.server.stable(
  'dictation requires explicit installation, serializes inference and uses persisted voice preferences',
  async ({ resources, expect }) => {
    const entered = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const { app, voice, settings } = await openVoice(resources, {
      assets,
      fetch: async () => new Response(bytes),
      transcribe: async (input) => {
        expect(input.assetPath(0)).toBe(`${app.store.db.path}.voice/ready/speech.gguf`);
        expect(input.filterSilence).toBe(false);
        expect(input.denoise).toBe(true);
        entered.resolve();
        await finish.promise;

        return { text: 'Dettato italiano.' };
      }
    });

    await expect(voice.transcribe({ samples: [0] })).rejects.toMatchObject({
      kind: 'model_unavailable'
    });
    await settings.saveVoiceSettings({ filterSilence: false, denoise: true });
    await voice.install();
    const transcription = voice.transcribe({ samples: [16384] });

    await entered.promise;

    try {
      await expect(voice.remove()).rejects.toMatchObject({ kind: 'invalid_input' });
      await expect(voice.transcribe({ samples: [0] })).rejects.toMatchObject({
        kind: 'invalid_input'
      });
    } finally {
      finish.resolve();
    }

    expect(await transcription).toEqual({ text: 'Dettato italiano.' });
    await voice.remove();
    expect((await voice.status()).state).toBe('missing');
  }
);

test.server.stable(
  'cancel reports staging cleanup failure and preserves the original install error',
  async ({ resources, createTestResources, expect, assert: assertions, vi }) => {
    const assert: test.Assert = assertions;
    const entered = Promise.withResolvers<void>();
    const failure = new StudyError('internal', 'Could not remove partial speech model files');
    const download = VoiceModels.prototype.install;

    const install = vi.spyOn(VoiceModels.prototype, 'install').mockImplementation(async function (
      this: VoiceModels,
      signal
    ) {
      try {
        await download.call(this, signal);
      } catch (cause) {
        if (signal.aborted) throw failure;

        throw cause;
      }
    });

    createTestResources().defer(() => install.mockRestore());
    const { voice } = await openVoice(resources, {
      assets,
      transcribe: unexpectedRecognition,
      fetch: async (_url, options) =>
        new Promise<Response>((_, reject) => {
          const signal = options?.signal;

          signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
          entered.resolve();
        })
    });
    const installing = voice.install();

    await entered.promise;
    const status = await voice.status();

    assert.ok('installationId' in status, 'Expected a download identity');

    await expect(voice.cancelInstall(status.installationId)).rejects.toBe(failure);
    await expect(installing).rejects.toBe(failure);
  }
);

test.server.stable(
  'cancelling dictation waits for native cleanup before allowing model removal',
  async ({ resources, expect }) => {
    const entered = Promise.withResolvers<void>();
    const aborted = Promise.withResolvers<void>();
    const cleanup = Promise.withResolvers<void>();
    const app = await resources.openApp({
      voice: {
        assets,
        fetch: async () => new Response(bytes),
        transcribe: async (_input, signal) => {
          signal.addEventListener('abort', () => aborted.resolve(), { once: true });
          entered.resolve();
          await cleanup.promise;

          return { text: 'discarded' };
        }
      }
    });

    await app.nativeRuntime.runPromise(
      Effect.gen(function* () {
        const voice = yield* Voice;

        yield* voice.install();
        const task = yield* Effect.forkChild(voice.transcribe({ samples: [0] }));

        yield* Effect.promise(() => entered.promise);
        const interruption = yield* Effect.forkChild(Fiber.interrupt(task));

        yield* Effect.promise(() => aborted.promise);

        try {
          expect((yield* Effect.flip(voice.remove())).kind).toBe('invalid_input');
        } finally {
          cleanup.resolve();
        }

        yield* Fiber.join(interruption);
        yield* voice.remove();
        expect((yield* voice.status()).state).toBe('missing');
      })
    );
  }
);

test.server.stable(
  'interrupted model removal retains exclusivity until filesystem cleanup finishes',
  async ({ resources, createTestResources, expect, vi }) => {
    const entered = Promise.withResolvers<void>();
    const cleanup = Promise.withResolvers<void>();
    const interrupting = Promise.withResolvers<void>();
    const remove = VoiceModels.prototype.remove;

    const spy = vi.spyOn(VoiceModels.prototype, 'remove').mockImplementation(async function (
      this: VoiceModels
    ) {
      entered.resolve();
      await cleanup.promise;

      return remove.call(this);
    });

    createTestResources().defer(() => spy.mockRestore());
    const app = await resources.openApp({
      voice: { assets, fetch: async () => new Response(bytes), transcribe: unexpectedRecognition }
    });

    await app.nativeRuntime.runPromise(
      Effect.gen(function* () {
        const voice = yield* Voice;

        yield* voice.install();
        const task = yield* Effect.forkChild(voice.remove());

        yield* Effect.promise(() => entered.promise);
        const cancelled = yield* Effect.forkChild(
          Effect.sync(() => interrupting.resolve()).pipe(Effect.andThen(Fiber.interrupt(task)))
        );

        yield* Effect.promise(() => interrupting.promise);

        try {
          expect((yield* Effect.flip(voice.install())).kind).toBe('invalid_input');
        } finally {
          cleanup.resolve();
        }

        yield* Fiber.join(cancelled);
        yield* voice.install();
        expect((yield* voice.status()).state).toBe('ready');
      })
    );
  }
);
