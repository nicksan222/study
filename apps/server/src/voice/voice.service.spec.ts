import { CryptoHasher } from 'bun';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp, TestAppOptions } from '../../test/testing/create-test-app.ts';
import { SpeechService } from '../core/speech/speech.service.ts';
import type { SpeechInput } from '../core/speech/speech.service.ts';
import { parakeetStrategy } from './strategies/parakeet.strategy.ts';
import { SPEECH_RECOGNITION, VoiceService } from './voice.service.ts';

const bytes = new Uint8Array([1, 2, 3]);

const assets = ['speech.gguf', 'vad.gguf'].map((filename) => ({
  filename,
  url: `https://example.test/${filename}`,
  size: bytes.length,
  sha256: new CryptoHasher('sha256').update(bytes).digest('hex')
}));

type Recognize = (input: SpeechInput, signal: AbortSignal) => Promise<{ text: string }>;

const apps: TestApp[] = [];

afterEach(async () => {
  for (const app of apps.splice(0)) {
    await app.close();
    await Bun.$`rm -rf ${app.databasePath}.voice`.quiet();
  }
});

/** Resolves `aborted` once `signal` aborts. */
function onAbort(signal: AbortSignal | null | undefined, aborted: () => void): void {
  signal?.addEventListener('abort', aborted, { once: true });
}

function unexpected(): Promise<never> {
  return Promise.reject(new Error('Unexpected speech recognition'));
}

async function open(recognize: Recognize, options: TestAppOptions = {}) {
  const app = await createTestApp({
    speechFetch: async () => new Response(bytes),
    ...options,
    overrides: [
      { provide: SPEECH_RECOGNITION, useValue: { ...parakeetStrategy, assets } },
      { provide: SpeechService, useValue: { transcribe: recognize } }
    ]
  });

  apps.push(app);

  return app;
}

describe('VoiceService', () => {
  test('dictation needs an explicit install, runs alone and uses saved voice preferences', async () => {
    const entered = Promise.withResolvers<SpeechInput>();
    const finish = Promise.withResolvers<void>();
    const app = await open(async (input) => {
      entered.resolve(input);
      await finish.promise;

      return { text: 'Dettato italiano.' };
    });
    const { client } = app;

    expect(await client.voice.status({})).toEqual({
      modelId: 'parakeet-tdt-v3',
      models: [parakeetStrategy.model],
      state: 'missing',
      downloadedBytes: 0,
      totalBytes: 6
    });
    await expect(client.voice.transcribe({ samples: [0] })).rejects.toMatchObject({
      kind: 'model_unavailable'
    });

    await client.settings.saveVoiceSettings({ filterSilence: false, denoise: true });
    await client.voice.install({});
    expect((await client.voice.status({})).state).toBe('ready');

    const transcription = client.voice.transcribe({ samples: [16384] });

    expect(await entered.promise).toEqual({
      samples: [16384],
      modelPath: `${app.databasePath}.voice/ready/speech.gguf`,
      vadPath: `${app.databasePath}.voice/ready/vad.gguf`,
      filterSilence: false,
      denoise: true
    });

    try {
      await expect(client.voice.remove({})).rejects.toMatchObject({ kind: 'invalid_input' });
      await expect(client.voice.transcribe({ samples: [0] })).rejects.toMatchObject({
        kind: 'invalid_input'
      });
    } finally {
      finish.resolve();
    }

    expect(await transcription).toEqual({ text: 'Dettato italiano.' });
    await client.voice.remove({});
    expect((await client.voice.status({})).state).toBe('missing');
  });

  test('cancelling a download removes its partial files and frees the models', async () => {
    const requested = Promise.withResolvers<void>();
    const { client } = await open(unexpected, {
      speechFetch: (_url, options) =>
        new Promise<Response>((_, reject) => {
          onAbort(options?.signal, () => reject(options?.signal?.reason));
          requested.resolve();
        })
    });
    const installing = client.voice.install({});

    await requested.promise;
    const status = await client.voice.status({});

    expect(status.state).toBe('downloading');
    expect(status.installationId).toBeDefined();
    await client.voice.cancelInstall({ installationId: status.installationId! });
    await expect(installing).rejects.toMatchObject({ kind: 'cancelled' });
    expect((await client.voice.status({})).state).toBe('missing');
    await expect(
      client.voice.cancelInstall({ installationId: status.installationId! })
    ).resolves.toEqual({});
  });

  test('cancelled dictation keeps the models claimed until recognition stops', async () => {
    const entered = Promise.withResolvers<void>();
    const aborted = Promise.withResolvers<void>();
    const cleanup = Promise.withResolvers<void>();
    const app = await open(async (_input, signal) => {
      entered.resolve();
      onAbort(signal, aborted.resolve);
      await cleanup.promise;

      throw new Error('Recognition stopped');
    });
    const voice = app.get(VoiceService);
    const request = new AbortController();

    await voice.install();
    const transcription = voice.transcribe({ samples: [0] }, request.signal);

    await entered.promise;
    request.abort();
    await aborted.promise;

    try {
      await expect(voice.remove()).rejects.toMatchObject({ kind: 'invalid_input' });
    } finally {
      cleanup.resolve();
    }

    await expect(transcription).rejects.toThrow('Recognition stopped');
    await voice.remove();
    expect((await voice.status()).state).toBe('missing');
  });

  test('rejects an unregistered model and a database without a directory', async () => {
    await expect(createTestApp({ speechModelId: 'unregistered-decoder' })).rejects.toMatchObject({
      kind: 'invalid_input'
    });

    const { client } = await open(unexpected, { databasePath: ':memory:' });

    await expect(client.voice.status({})).rejects.toMatchObject({ kind: 'unsupported' });
    await expect(client.voice.install({})).rejects.toMatchObject({ kind: 'unsupported' });
  });
});
