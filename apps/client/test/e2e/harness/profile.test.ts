import { test } from '@study/testing';

import { captureProfile, captureTimestamps } from './profile.ts';

test.unit.stable('canonical wall time rewinds only while a fixture records', async ({ expect }) => {
  const { clock, ago } = captureTimestamps();
  const wall = Date.parse(captureProfile.wallTime);

  expect(clock.now()).toBe(wall);
  expect(await ago(60, () => Promise.resolve(clock.now()))).toBe(wall - 60_000);
  expect(clock.now()).toBe(wall);
  await expect(ago(60, () => ago(30, () => Promise.resolve()))).rejects.toThrow();
  expect(clock.now()).toBe(wall);
  await expect(ago(5, () => Promise.reject(new Error('write failed')))).rejects.toThrow();
  expect(clock.now()).toBe(wall);
});
