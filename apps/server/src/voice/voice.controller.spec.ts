import { afterEach, describe, expect, expectTypeOf, test } from 'vite-plus/test';

import type { ContractInput } from '#core/rpc/contract.decorator';
import { SpeechService } from '#core/speech/speech.service';
import type { SpeechInput } from '#core/speech/speech.service';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { parakeetStrategy } from './strategies/parakeet.strategy.ts';
import { fixtureStrategy, openVoiceModule, speechBytes } from './support/voice-testing.ts';
import { VoiceController } from './voice.controller.ts';
import { SPEECH_RECOGNITION } from './voice.service.ts';

describe('VoiceController', () => {
  let fixture: Awaited<ReturnType<typeof openVoiceModule>>;

  afterEach(async () => {
    await fixture?.module.close();

    if (fixture) await Bun.$`rm -rf ${fixture.databasePath}.voice`.quiet();
  });

  test('aborting the install request stops the active model download', async () => {
    const requested = Promise.withResolvers<void>();
    const request = new AbortController();

    fixture = await openVoiceModule({
      fetch: (_url, options) =>
        new Promise<Response>((_, reject) => {
          const signal = options?.signal;

          signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
          requested.resolve();
        })
    });
    const controller = fixture.module.get(VoiceController);
    const installing = controller.install({}, { signal: request.signal });

    expectTypeOf<Parameters<VoiceController['install']>[0]>().toEqualTypeOf<
      ContractInput<'voice', 'install'>
    >();
    await requested.promise;
    request.abort();
    await expect(installing).rejects.toMatchObject({ kind: 'cancelled' });
    expect(await controller.status()).toMatchObject({ state: 'missing', downloadedBytes: 0 });
  });
});

describe('VoiceController over oRPC', () => {
  let app: TestApp;

  afterEach(async () => {
    await app?.close();

    if (app) await Bun.$`rm -rf ${app.databasePath}.voice`.quiet();
  });

  test('dictation needs an explicit install, runs alone and uses saved voice preferences', async () => {
    const entered = Promise.withResolvers<SpeechInput>();
    const finish = Promise.withResolvers<void>();
    const recognize: SpeechService['transcribe'] = async (input) => {
      entered.resolve(input);
      await finish.promise;

      return { text: 'Dettato italiano.' };
    };

    app = await createTestApp({
      fetch: async () => new Response(speechBytes),
      configure(builder) {
        builder.overrideProvider(SPEECH_RECOGNITION).useValue(fixtureStrategy);
        builder.overrideProvider(SpeechService).useValue({ transcribe: recognize });
      }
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
});
