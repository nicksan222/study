import { Test } from '@nestjs/testing';
import { assert, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import {
  publishedMaterial,
  StudyContentTestingModule
} from '../../../test/testing/study-content-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { LearningRepository } from './learning.repository.ts';

test('attempt answers stay bound to the selected snapshot through publication and completion', async () => {
  const module = await Test.createTestingModule({
    imports: [
      DatabaseTestingModule.forRoot(),
      WorkflowTestingModule.forRoot({ worker: false }),
      StudyContentTestingModule
    ],
    providers: [LearningRepository]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const learning = module.get(LearningRepository);
    const writeQuiz = async (prompt: string) =>
      (
        await database.transaction(['materials'], async (tx) =>
          publishedMaterial(module, tx, {
            title: prompt,
            content: {
              kind: 'quiz',
              questions: [{ kind: 'open', prompt, referenceAnswer: 'ATP', explanation: 'Energy' }]
            }
          })
        )
      ).version;
    const original = await writeQuiz('What carries energy?');
    const other = await writeQuiz('What stores DNA?');

    assert(original.kind === 'quiz' && other.kind === 'quiz');
    const attempt = await database.transaction(['learning'], async (tx) =>
      learning.startQuiz(tx, { versionId: original.id })
    );
    const submit = async (questionId: (typeof attempt.questions)[number]['id']) =>
      database.transaction(['learning'], async (tx) =>
        learning.answerQuestion(tx, {
          attemptId: attempt.id,
          questionId,
          answer: { type: 'open', answer: 'ATP' }
        })
      );

    await expect(submit(other.content.questions[0]!.id)).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    const questionId = original.content.questions[0]!.id;

    expect((await submit(questionId)).questions).toMatchObject([
      { id: questionId, answer: { type: 'open', answer: 'ATP' } }
    ]);
    expect(
      await database.transaction(['learning'], async (tx) => learning.finishQuiz(tx, attempt.id))
    ).toMatchObject({ status: 'completed', versionId: original.id });
    await expect(submit(questionId)).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
  } finally {
    await module.close();
  }
});
