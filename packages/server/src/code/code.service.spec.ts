import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { CodeService } from './code.service.ts';

function start(app: TestApp, code: string, signal = new AbortController().signal) {
  return app.get(CodeService).run(code, signal);
}

test('reads return IDs as text', async () => {
  await using app = await createTestApp();
  const { id } = await app.client.projects.create({ name: 'Biology' });

  const result = await start(
    app,
    `const { items } = await study.projects.list({ limit: 10 });
     console.log('found', items.length);
     return items.map(({ id, name }) => ({ id, name }));`
  );

  expect(result).toStrictEqual({
    status: 'done',
    result: JSON.stringify([{ id: String(id), name: 'Biology' }]),
    truncated: false,
    logs: expect.stringContaining('found 1'),
    changes: []
  });
});

test('changes and deletions run at once and are reported', async () => {
  await using app = await createTestApp();
  const { id } = await app.client.projects.create({ name: 'Biology' });

  expect(
    await start(
      app,
      `await study.projects.create({ name: 'Physics' });
       await study.projects.delete({ id: '${id}' });
       throw new Error('Late mistake');`
    )
  ).toMatchObject({
    status: 'failed',
    error: expect.stringContaining('Late mistake'),
    changes: ['study.projects.create', 'study.projects.delete']
  });
  expect((await app.client.projects.list({ limit: 10 })).items).toMatchObject([
    { name: 'Physics' }
  ]);
});

test('a stopped run changes nothing', async () => {
  await using app = await createTestApp();
  const stopped = AbortSignal.abort(new Error('Stopped'));

  await expect(start(app, `await study.projects.create({ name: 'A' });`, stopped)).rejects.toThrow(
    'Stopped'
  );
  expect(await app.client.projects.list({ limit: 10 })).toMatchObject({ items: [] });
});

test.each([
  ['a closed group', 'return typeof study.auth;', { status: 'done', result: '"undefined"' }],
  [
    'an invalid input',
    'await study.projects.list({ limit: "many" });',
    { status: 'failed', error: expect.stringContaining('limit') }
  ],
  [
    'too many calls',
    'for (let i = 0; i < 300; i++) await study.projects.list({ limit: 1 });',
    { status: 'failed', error: expect.stringContaining('200') }
  ]
])('code cannot use %s', async (_name, code, expected) => {
  await using app = await createTestApp();

  expect(await start(app, code)).toMatchObject(expected);
});

test('a missing item is an error the code can handle by kind', async () => {
  await using app = await createTestApp();

  expect(
    await start(
      app,
      `try { await study.projects.get({ id: '999' }); } catch (error) { return error.kind; }`
    )
  ).toMatchObject({ status: 'done', result: '"not_found"' });
});
