import { createTestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { ScriptedNarrator, serveVoice } from '#test/narrator';

import { NarrationService } from './narration.service.ts';

const signal = () => new AbortController().signal;

test('the narrator reads once its voice is installed, also after a restart, until removed', async () => {
  const narrator = new ScriptedNarrator();
  await using app = await createTestApp({ fetch: serveVoice, configure: narrator.configure });
  const narrate = () => app.get(NarrationService).narrate(['Ciao.'], 'it', signal());

  expect(await narrate()).toBeUndefined();
  await app.client.voice.installNarrator({});
  expect(await app.client.voice.narratorStatus({})).toMatchObject({ state: 'ready' });
  expect(await narrate()).toHaveLength(1);

  await using reopened = await app.reopen();

  expect(await reopened.client.voice.narratorStatus({})).toMatchObject({ state: 'ready' });
  await reopened.client.voice.removeNarrator({});
  expect(await reopened.client.voice.narratorStatus({})).toMatchObject({ state: 'missing' });
});

test('cancelling the download leaves dictation alone and allows another try', async () => {
  const requested = Promise.withResolvers<void>();
  let stall = true;
  await using app = await createTestApp({
    configure: new ScriptedNarrator().configure,
    fetch: (_, options) => {
      if (!stall) return serveVoice();

      return new Promise<Response>((_resolve, reject) => {
        const { signal: stopped } = options ?? {};

        stopped?.addEventListener('abort', () => reject(stopped.reason), { once: true });
        requested.resolve();
      });
    }
  });
  const installing = Promise.allSettled([app.client.voice.installNarrator({})]);

  await requested.promise;
  const { installationId } = await app.client.voice.narratorStatus({});

  expect(await app.client.voice.status({})).toMatchObject({ state: 'missing' });
  await app.client.voice.cancelNarratorInstall({ installationId: installationId! });
  expect(await installing).toMatchObject([{ status: 'rejected' }]);
  expect(await app.client.voice.narratorStatus({})).toMatchObject({ state: 'missing' });

  stall = false;
  await app.client.voice.installNarrator({});
  expect(await app.client.voice.narratorStatus({})).toMatchObject({ state: 'ready' });
});
