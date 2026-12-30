import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import type { StudyError } from '#api/errors';
import { ScriptedNarrator, serveVoice } from '#test/narrator';

import { NarrationService } from './narration.service.ts';

const narrate = (app: TestApp, lines = ['Ciao.']) =>
  app.get(NarrationService).narrate(lines, 'it', new AbortController().signal);

test('the narrator reads once its voice is installed, also after a restart, until removed', async () => {
  const narrator = new ScriptedNarrator();
  await using app = await createTestApp({ fetch: serveVoice, configure: narrator.configure });

  expect(await narrate(app)).toBeUndefined();
  await app.client.voice.installNarrator({});
  expect(await app.client.voice.narratorStatus({})).toMatchObject({ state: 'ready' });
  expect(await narrate(app)).toHaveLength(1);

  await using reopened = await app.reopen();

  expect(await reopened.client.voice.narratorStatus({})).toMatchObject({ state: 'ready' });
  expect(await narrate(reopened)).toHaveLength(1);
  await reopened.client.voice.removeNarrator({});
  expect(await reopened.client.voice.narratorStatus({})).toMatchObject({ state: 'missing' });
  expect(await narrate(reopened)).toBeUndefined();
});

test('a voice that is being removed is never read with, nor reported as a lasting failure', async () => {
  const narrator = new ScriptedNarrator();
  await using app = await createTestApp({ fetch: serveVoice, configure: narrator.configure });

  await app.client.voice.installNarrator({});
  const reading = narrate(app).catch((error: StudyError) => error.kind);

  await app.get(NarrationService).remove();
  expect([undefined, 'transient']).toContain(await reading);
  expect(narrator.requests).toEqual([]);
  expect(await narrate(app)).toBeUndefined();
});

test('a line the voice cannot read is a silence, and text with none it can read is not voiced', async () => {
  const narrator = new ScriptedNarrator();
  await using app = await createTestApp({ fetch: serveVoice, configure: narrator.configure });

  await app.client.voice.installNarrator({});
  const spoken = await narrate(app, ['Acqua.', '水。', 'Fuoco.']);

  expect(narrator.requests).toEqual([{ lines: ['Acqua.', 'Fuoco.'], language: 'it' }]);
  expect(spoken!.map(({ samples }) => samples.some((sample) => sample !== 0))).toEqual([
    true,
    false,
    true
  ]);
  expect(await narrate(app, ['水。', '火。'])).toBeUndefined();
});

test('cancelling the download allows another try', async () => {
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
