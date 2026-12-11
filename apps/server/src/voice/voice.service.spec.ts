import { afterEach, describe, expect, test } from 'vite-plus/test';

import { openVoiceModule, speechBytes } from './support/voice-testing.ts';
import { VoiceService } from './voice.service.ts';

describe('VoiceService', () => {
  let fixture: Awaited<ReturnType<typeof openVoiceModule>>;

  afterEach(async () => {
    await fixture?.module.close();

    if (fixture && fixture.databasePath !== ':memory:')
      await Bun.$`rm -rf ${fixture.databasePath}.voice`.quiet();
  });

  test('cancelling a download removes its partial files and frees the models', async () => {
    const requested = Promise.withResolvers<void>();

    fixture = await openVoiceModule({
      fetch: (url, options) => {
        if (typeof url === 'string' && url.endsWith('/speech.gguf'))
          return Promise.resolve(new Response(speechBytes));

        return new Promise<Response>((_, reject) => {
          const signal = options?.signal;

          signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
          requested.resolve();
        });
      }
    });
    const voice = fixture.module.get(VoiceService);
    const installing = voice.install();

    await requested.promise;
    const status = await voice.status();
    const partial = `${fixture.databasePath}.voice/installing/speech.gguf`;

    expect(status.state).toBe('downloading');
    expect(await Bun.file(partial).exists()).toBe(true);
    expect(status.installationId).toBeDefined();
    await Promise.all([
      expect(installing).rejects.toMatchObject({ kind: 'cancelled' }),
      voice.cancelInstall(status.installationId!)
    ]);
    expect(await Bun.file(partial).exists()).toBe(false);
    expect((await voice.status()).state).toBe('missing');
    await expect(voice.cancelInstall(status.installationId!)).resolves.toEqual({});
  });

  test('cancelled dictation keeps the models claimed until recognition stops', async () => {
    const entered = Promise.withResolvers<void>();
    const aborted = Promise.withResolvers<void>();
    const cleanup = Promise.withResolvers<void>();

    fixture = await openVoiceModule({
      recognize: async (_input, signal) => {
        entered.resolve();
        signal.addEventListener('abort', () => aborted.resolve(), { once: true });
        await cleanup.promise;

        throw new Error('Recognition stopped');
      }
    });
    const voice = fixture.module.get(VoiceService);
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

  test('dictation is unavailable when the application has no persistent directory', async () => {
    fixture = await openVoiceModule({ databasePath: ':memory:' });
    const voice = fixture.module.get(VoiceService);

    await expect(voice.status()).rejects.toMatchObject({ kind: 'unsupported' });
    await expect(voice.install()).rejects.toMatchObject({ kind: 'unsupported' });
  });
});
