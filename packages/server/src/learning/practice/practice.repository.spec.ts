import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { projects } from '#core/database/index';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import {
  projectPageInput,
  StudyContentTestingModule
} from '../../../test/testing/study-content-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { LearningRepository } from '../quizzes/learning.repository.ts';
import { PracticeRepository } from './practice.repository.ts';

test('retry fences out prior generation failures and stopping the session fences the active one', async () => {
  const module = await Test.createTestingModule({
    imports: [
      DatabaseTestingModule.forRoot(),
      WorkflowTestingModule.forRoot({ worker: false }),
      StudyContentTestingModule
    ],
    providers: [LearningRepository, PracticeRepository]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const practice = module.get(PracticeRepository);
    const { projectId, slotId, epoch } = await database.transaction(
      ['projects', 'pages', 'learning'],
      async (tx) => {
        const { id } = (await tx.orm
          .insert(projects)
          .values({ name: 'Practice', created_at: 0n, updated_at: 0n })
          .returning()
          .get())!;

        const inputs = [await projectPageInput(module, tx, id)];
        const [slotId] = await practice.startPractice(tx, id, inputs);

        return { projectId: id, slotId: slotId!, epoch: (await practice.control(tx, id))!.epoch };
      }
    );
    const fail = async (generationEventId: string) =>
      database.transaction(['learning'], async (tx) =>
        practice.failPractice(tx, { slotId, projectId, generationEventId, errorKind: 'auth' })
      );
    const retry = async () =>
      database.transaction(['learning'], async (tx) => practice.retryPractice(tx, slotId));

    expect(await fail(slotId)).toBe(true);
    expect(await retry()).toMatchObject({ requested: true, slot: { generationAttempt: 1n } });
    expect(await fail(slotId)).toBe(false);
    expect(await retry()).toMatchObject({ requested: false });
    expect(await fail(`${slotId}/retry/1`)).toBe(true);

    await database.transaction(['learning'], async (tx) =>
      practice.stopPractice(tx, projectId, epoch)
    );

    expect(await fail(`${slotId}/retry/1`)).toBe(false);
    expect(await database.read(async (tx) => practice.practice(tx, projectId))).toMatchObject({
      enabled: false,
      slots: []
    });
  } finally {
    await module.close();
  }
});
