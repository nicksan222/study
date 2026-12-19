import { callTool, FakeModel, overrideModels } from '@nestjs/ai/testing';
import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { projectIdSchema } from '#api/ids';
import { AppModule } from '#app';
import { BunModule } from '#bun';
import { DatabaseService } from '#core/database';
import { projects } from '#schema';

import { ProjectsService } from '../projects.service.ts';

async function openProjectsTools() {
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

  return module;
}

test('creates a subject once when the model repeats the same tool call', async () => {
  const module = await openProjectsTools();

  const first = await callTool(module, 'create_subject', { name: ' Biology ' });
  const created = await callTool(module, 'create_subject', { name: 'Biology' });

  expect(created).toStrictEqual(first);
  expect(created).toMatchObject({ name: 'Biology' });
  expect((await module.get(ProjectsService).list({ limit: 10 })).items).toHaveLength(1);
});

test('schedules a subject through a full-width decimal tool identifier', async () => {
  const module = await openProjectsTools();
  const id = projectIdSchema.parse(9007199254740993n);

  await module
    .get(DatabaseService)
    .transaction(['projects'], (tx) =>
      tx.insert(projects).values({ id, name: 'Biology', created_at: 1n, updated_at: 1n }).run()
    );

  await expect(
    callTool(module, 'set_subject_exam', { id: id.toString(), examOn: '2027-01-20' })
  ).resolves.toMatchObject({ id: id.toString(), name: 'Biology', examOn: '2027-01-20' });
  expect((await module.get(ProjectsService).get(id)).examOn).toBe('2027-01-20');
});
