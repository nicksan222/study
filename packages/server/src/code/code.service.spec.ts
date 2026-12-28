import { createTestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { CodeService } from './code.service.ts';

test('a stopped run changes nothing', async () => {
  await using app = await createTestApp();
  const stopped = AbortSignal.abort(new Error('Stopped'));

  await expect(
    app.get(CodeService).run(`await study.projects.create({ name: 'A' });`, stopped)
  ).rejects.toThrow('Stopped');
  expect(await app.client.projects.list({ limit: 10 })).toMatchObject({ items: [] });
});
