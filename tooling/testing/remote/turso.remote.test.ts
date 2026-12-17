/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Proves the Turso fixture against a real Turso account.                             │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { requireEnvironment } from '@study/tooling/testing/environment';
import { test } from 'vite-plus/test';

import { tursoDatabase } from './turso.ts';

const { TURSO_PLATFORM_TOKEN: token } = requireEnvironment('TURSO_PLATFORM_TOKEN');

test('a Turso database lives exactly as long as the test holds it', async ({ expect }) => {
  const database = await tursoDatabase(token);

  {
    await using held = database;

    expect(await held.exists()).toBe(true);
    expect(held.url).toMatch(/^turso:\/\/study-e2e-[0-9a-f]{8}-[a-z0-9.-]+\.turso\.io$/);
  }

  expect(await database.exists()).toBe(false);
});
