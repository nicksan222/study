import { afterEach, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { SpeechService } from '../core/speech/speech.service.ts';
import type { SpeechInput } from '../core/speech/speech.service.ts';
import { parakeetStrategy } from './strategies/parakeet.strategy.ts';
import { fixtureStrategy, speechBytes } from './support/voice-testing.ts';
import { SPEECH_RECOGNITION } from './voice.service.ts';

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
    speechFetch: async () => new Response(speechBytes),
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
