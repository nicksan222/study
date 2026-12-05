import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { ProjectsController } from './projects.controller.ts';
import { ProjectsModule } from './projects.module.ts';

test('deletes only the project identified by the request', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(), ProjectsModule]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();

  const controller = module.get(ProjectsController);
  const first = controller.create({ name: 'Physics' });
  const second = controller.create({ name: 'Chemistry' });

  expect(controller.delete({ id: first.id })).toBe(true);
  expect(controller.delete({ id: first.id })).toBe(false);
  expect(controller.find({ id: first.id })).toBeNull();
  expect(controller.list({ limit: 10 }).items).toStrictEqual([second]);
});
