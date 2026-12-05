import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import {
  projectPageInput,
  StudyContentTestingModule
} from '../../../test/testing/study-content-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
import { projects } from '../../core/database/index.ts';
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
    const { projectId, slotId, epoch } = database.transaction(
      ['projects', 'pages', 'learning'],
      (tx) => {
        const { id } = tx.orm
          .insert(projects)
          .values({ name: 'Practice', created_at: 0n, updated_at: 0n })
          .returning()
          .get()!;

        const inputs = [projectPageInput(module, tx, id)];
        const [slotId] = practice.startPractice(tx, id, inputs);

        return { projectId: id, slotId: slotId!, epoch: practice.control(tx, id)!.epoch };
      }
    );
    const fail = (generationEventId: string) =>
      database.transaction(['learning'], (tx) =>
        practice.failPractice(tx, { slotId, projectId, generationEventId, errorKind: 'auth' })
      );
    const retry = () =>
      database.transaction(['learning'], (tx) => practice.retryPractice(tx, slotId));

    expect(fail(slotId)).toBe(true);
    expect(retry()).toMatchObject({ requested: true, slot: { generationAttempt: 1n } });
    expect(fail(slotId)).toBe(false);
    expect(retry()).toMatchObject({ requested: false });
    expect(fail(`${slotId}/retry/1`)).toBe(true);

    database.transaction(['learning'], (tx) => practice.stopPractice(tx, projectId, epoch));

    expect(fail(`${slotId}/retry/1`)).toBe(false);
    expect(database.read((tx) => practice.practice(tx, projectId))).toMatchObject({
      enabled: false,
      slots: []
    });
  } finally {
    await module.close();
  }
});
