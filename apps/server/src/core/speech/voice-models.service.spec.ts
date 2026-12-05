import { Test } from '@nestjs/testing';
import { CryptoHasher } from 'bun';
import { describe, expect, it, onTestFinished } from 'vite-plus/test';

import { STUDY_OPTIONS, studyOptions } from '../config/study-options.ts';
import { HttpFetch } from '../http/http-fetch.service.ts';
import { temporaryDatabase } from '../workflows/testing/database-files.ts';
import { VoiceModelsService } from './voice-models.service.ts';

const payload = new TextEncoder().encode('verified model');

const asset = {
  filename: 'test.gguf',
  url: 'https://example.test/model',
  size: payload.length,
  sha256: new CryptoHasher('sha256').update(payload).digest('hex')
};

async function voiceModels(request: () => Promise<Response>, databasePath = temporaryDatabase()) {
  const module = await Test.createTestingModule({
    providers: [
      { provide: STUDY_OPTIONS, useValue: studyOptions({ databasePath }) },
      { provide: HttpFetch, useValue: { fetch: request } },
      VoiceModelsService
    ]
  }).compile();

  onTestFinished(async () => {
    try {
      await module.close();
    } finally {
      if (databasePath !== ':memory:') await Bun.$`rm -rf ${databasePath}.voice`.quiet();
    }
  });

  return module.get(VoiceModelsService);
}

describe('VoiceModelsService', () => {
  const signal = AbortSignal.any([]);

  it('downloads only on an explicit install and publishes verified files', async () => {
    let requests = 0;
    const service = await voiceModels(async () => {
      requests += 1;

      return new Response(payload);
    });
    const models = service.model('', [asset]);

    expect(await models.status()).toEqual({
      state: 'missing',
      downloadedBytes: 0,
      totalBytes: payload.length
    });
    expect(requests).toBe(0);

    await models.install(signal);
    expect((await models.status()).state).toBe('ready');
    expect(await Bun.file(models.path(0)).text()).toBe('verified model');

    await models.remove();
    expect((await models.status()).state).toBe('missing');
  });

  it('rejects files that fail the integrity check and leaves nothing staged', async () => {
    const service = await voiceModels(async () => new Response(new Uint8Array(payload.length)));
    const models = service.model('models/test', [asset]);

    await expect(models.install(signal)).rejects.toMatchObject({ kind: 'invalid_input' });
    expect((await models.status()).state).toBe('missing');
    expect(await Bun.file(`${models.root}/installing/test.gguf`).exists()).toBe(false);
  });

  it('cancels an install that is aborted and downloads nothing', async () => {
    let requests = 0;
    const service = await voiceModels(async () => {
      requests += 1;

      return new Response(payload);
    });
    const models = service.model('', [asset]);

    await expect(models.install(AbortSignal.abort())).rejects.toMatchObject({ kind: 'cancelled' });
    expect(requests).toBe(0);
    expect((await models.status()).state).toBe('missing');
  });

  it('has no model directory for an in-memory database', async () => {
    const service = await voiceModels(async () => new Response(payload), ':memory:');

    expect(() => service.model('', [asset])).toThrow(
      expect.objectContaining({ kind: 'unsupported' })
    );
  });
});
