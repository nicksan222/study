import { test } from '@study/testing';

import { captureProfile, captureTimestamps } from './profile.ts';

test.unit.stable('canonical wall time rewinds only while a fixture records', async ({ expect }) => {
  const wall = Date.parse(captureProfile.wallTime);
  let now = wall;
  const { ago } = captureTimestamps((millis) => {
    now += millis;
  });

  expect(now).toBe(wall);
  expect(await ago(60, () => Promise.resolve(now))).toBe(wall - 60_000);
  expect(now).toBe(wall);
  await expect(ago(60, () => ago(30, () => Promise.resolve()))).rejects.toThrow();
  expect(now).toBe(wall);
  await expect(ago(5, () => Promise.reject(new Error('write failed')))).rejects.toThrow();
  expect(now).toBe(wall);
});
