/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Proves two devices keep one library through a real Turso database.                 │
 * │                                                                                          │
 * │ Each device is the whole server on its own port, driven through the client the app uses; │
 * │ only the database they join is made here, and it is deleted however the test ends.      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { requireEnvironment } from '@study/env';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { test } from 'vite-plus/test';

import { tursoDatabase } from './turso.ts';

const { TURSO_PLATFORM_TOKEN: platformKey } = requireEnvironment('TURSO_PLATFORM_TOKEN');

/** A device signed in as `username`, joined to that user's existing database. */
async function device(username: string) {
  const app = await createTestApp();

  await app.client.settings.saveAppSettings({
    ...(await app.client.settings.appSettings({})),
    username
  });

  return app;
}

async function join({ client }: TestApp) {
  const found = await client.sync.connect({ provider: 'turso', platformKey });

  return client.sync.connect({ provider: 'turso', platformKey, confirmedHostname: found.hostname });
}

async function projects({ client }: TestApp) {
  const { items } = await client.projects.list({ limit: 10 });

  return items.map(({ name }) => name).toSorted();
}

test('two devices signed in as one user converge on what either writes', async ({ expect }) => {
  await using database = await tursoDatabase(platformKey);
  const username = database.name.replace(/^study-/, '');
  await using laptop = await device(username);
  await using phone = await device(username);

  // Written before the laptop ever connects, as a library used offline would be.
  await laptop.client.projects.create({ name: 'Physics' });
  await expect(join(laptop)).resolves.toMatchObject({ status: 'connected' });
  await expect(join(phone)).resolves.toMatchObject({ status: 'connected' });
  await phone.client.projects.create({ name: 'Chemistry' });

  for (const each of [laptop, phone])
    await expect
      .poll(() => projects(each), { timeout: 120_000, interval: 5_000 })
      .toStrictEqual(['Chemistry', 'Physics']);

  await phone.client.sync.disconnect({});

  await expect(phone.client.sync.status({})).resolves.toMatchObject({ database: null });
  await expect(projects(phone)).resolves.toStrictEqual(['Chemistry', 'Physics']);
}, 300_000);
