import { afterEach, expect, expectTypeOf, test } from 'vite-plus/test';

import type { ContractInput } from '../core/rpc/contract.decorator.ts';
import { openVoiceModule } from './support/voice-testing.ts';
import { VoiceController } from './voice.controller.ts';

let fixture: Awaited<ReturnType<typeof openVoiceModule>>;

afterEach(async () => {
  await fixture?.module.close();

  if (fixture) await Bun.$`rm -rf ${fixture.databasePath}.voice`.quiet();
});

test('aborting the install request stops the active model download', async () => {
  const requested = Promise.withResolvers<void>();
  const request = new AbortController();

  fixture = await openVoiceModule({
    speechFetch: (_url, options) =>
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
