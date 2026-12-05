import { Test } from '@nestjs/testing';
import { assert, expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import {
  publishedMaterial,
  StudyContentTestingModule
} from '../../../test/testing/study-content-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
import { ReviewSchedulerService } from '../../core/scheduling/review-scheduler.service.ts';
import { LearningRepository } from '../quizzes/learning.repository.ts';
import { LearningReviewRepository } from './learning-review.repository.ts';

test('persists reviews in order and leaves the schedule intact after a backdated review', async () => {
  const module = await Test.createTestingModule({
    imports: [
      DatabaseTestingModule.forRoot(),
      WorkflowTestingModule.forRoot({ worker: false }),
      StudyContentTestingModule
    ],
    providers: [ReviewSchedulerService, LearningRepository, LearningReviewRepository]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const reviews = module.get(LearningReviewRepository);
    const { version } = database.transaction(['materials'], (tx) =>
      publishedMaterial(module, tx, {
        title: 'Cell energy',
        content: { kind: 'flashcards', cards: [{ front: 'What carries energy?', back: 'ATP' }] }
      })
    );

    assert(version.kind === 'flashcards');
    const cardId = version.content.cards[0]!.cardId;
    const at = 1_000_000_000n;
    const first = database.transaction(['learning'], (tx) =>
      reviews.reviewCard(tx, version.id, cardId, 'again', at)
    );
    const next = database.transaction(['learning'], (tx) =>
      reviews.reviewCard(tx, version.id, cardId, 'good', first.schedule.due)
    );

    expect(next.schedule).toMatchObject({ reps: 2n, last_review: first.schedule.due });
    expect(() =>
      database.transaction(['learning'], (tx) =>
        reviews.reviewCard(tx, version.id, cardId, 'easy', at)
      )
    ).toThrow(expect.objectContaining({ kind: 'invalid_input' }));

    const scope = { versionId: version.id, cardId, limit: 1 };
    const latest = database.read((tx) => reviews.reviewHistory(tx, scope));

    expect(latest).toMatchObject({
      items: [{ review: { id: next.review.id, rating: 'good' } }],
      nextCursor: next.review.id
    });
    expect(
      database.read((tx) => reviews.reviewHistory(tx, { ...scope, cursor: latest.nextCursor! }))
    ).toMatchObject({
      items: [{ review: { id: first.review.id, rating: 'again' } }],
      nextCursor: null
    });
  } finally {
    await module.close();
  }
});
