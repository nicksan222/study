import { Test } from '@nestjs/testing';
import { assert, expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import {
  publishedMaterial,
  StudyContentTestingModule
} from '../../../test/testing/study-content-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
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
    const writeQuiz = (prompt: string) =>
      database.transaction(['materials'], (tx) =>
        publishedMaterial(module, tx, {
          title: prompt,
          content: {
            kind: 'quiz',
            questions: [{ kind: 'open', prompt, referenceAnswer: 'ATP', explanation: 'Energy' }]
          }
        })
      ).version;
    const original = writeQuiz('What carries energy?');
    const other = writeQuiz('What stores DNA?');

    assert(original.kind === 'quiz' && other.kind === 'quiz');
    const attempt = database.transaction(['learning'], (tx) =>
      learning.startQuiz(tx, { versionId: original.id })
    );
    const submit = (questionId: (typeof attempt.questions)[number]['id']) =>
      database.transaction(['learning'], (tx) =>
        learning.answerQuestion(tx, {
          attemptId: attempt.id,
          questionId,
          answer: { type: 'open', answer: 'ATP' }
        })
      );

    expect(() => submit(other.content.questions[0]!.id)).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    const questionId = original.content.questions[0]!.id;

    expect(submit(questionId).questions).toMatchObject([
      { id: questionId, answer: { type: 'open', answer: 'ATP' } }
    ]);
    expect(
      database.transaction(['learning'], (tx) => learning.finishQuiz(tx, attempt.id))
    ).toMatchObject({ status: 'completed', versionId: original.id });
    expect(() => submit(questionId)).toThrow(expect.objectContaining({ kind: 'invalid_input' }));
  } finally {
    await module.close();
  }
});
