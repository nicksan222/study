import { callTool, FakeModel, overrideModels } from '@nestjs/ai/testing';
import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { AppModule } from '#app';
import { BunModule } from '#bun';
import { ProjectsService } from '#projects';

async function openCodeTools() {
  const module = await overrideModels(
    Test.createTestingModule({
      imports: [
        AppModule.forRoot({ databasePath: ':memory:', modelUpdateNotices: false }, BunModule)
      ]
    }),
    { smart: new FakeModel() }
  ).compile();

  onTestFinished(() => module.close());
  await module.init();

  return {
    projects: module.get(ProjectsService, { strict: false }),
    find: (query: string) => callTool(module, 'find_study_functions', { query }),
    run: (code: string) => callTool(module, 'run_code', { code })
  };
}

test('the model finds a function with its input', async () => {
  const { find } = await openCodeTools();

  expect(await find('rename a project')).toMatchObject({
    functions: expect.arrayContaining([
      expect.objectContaining({
        name: 'study.projects.rename',
        changesData: true,
        input: expect.objectContaining({ type: 'object' })
      })
    ])
  });
});

test('reads return IDs as text', async () => {
  const { projects, run } = await openCodeTools();
  const { id } = await projects.create({ name: 'Biology' });

  expect(
    await run(
      `const { items } = await study.projects.list({ limit: 10 });
       console.log('found', items.length);
       return items.map(({ id, name }) => ({ id, name }));`
    )
  ).toStrictEqual({
    status: 'done',
    result: JSON.stringify([{ id: String(id), name: 'Biology' }]),
    truncated: false,
    logs: expect.stringContaining('found 1'),
    changes: []
  });
});

test('changes and deletions run at once and are reported', async () => {
  const { projects, run } = await openCodeTools();
  const { id } = await projects.create({ name: 'Biology' });

  expect(
    await run(
      `await study.projects.create({ name: 'Physics' });
       await study.projects.delete({ id: '${id}' });
       throw new Error('Late mistake');`
    )
  ).toMatchObject({
    status: 'failed',
    error: expect.stringContaining('Late mistake'),
    changes: ['study.projects.create', 'study.projects.delete']
  });
  expect((await projects.list({ limit: 10 })).items).toMatchObject([{ name: 'Physics' }]);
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
  const { run } = await openCodeTools();

  expect(await run(code)).toMatchObject(expected);
});

test('a missing item is an error the code can handle by kind', async () => {
  const { run } = await openCodeTools();

  expect(
    await run(
      `try { await study.projects.get({ id: '999' }); } catch (error) { return error.kind; }`
    )
  ).toMatchObject({ status: 'done', result: '"not_found"' });
});

test('the tool refuses empty code before running anything', async () => {
  const { run } = await openCodeTools();

  await expect(run('')).rejects.toMatchObject({ toolName: 'run_code' });
});
