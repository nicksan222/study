import { expect, test } from 'vite-plus/test';

import { openLearningApp } from '../../../test/testing/learning-service.ts';
import { SettingsService } from '../../settings/settings.service.ts';

test('daily allowance limits new cards and review schedules persist', async () => {
  const { app, learning, materials, projects } = await openLearningApp();
  const settings = app.get(SettingsService);
  const project = await projects.create({ name: 'P' });

  await settings.saveReviewSettings({ newCardsPerDay: 1 });
  const material = await materials.create({
    title: 'Deck',
    projectId: project.id,
    publish: true,
    content: {
      kind: 'flashcards',
      cards: [
        { front: 'front', back: 'back' },
        { front: 'front', back: 'back' }
      ]
    }
  });
  const version = material.version;
  const due = async () =>
    (await learning.dueCards({ projectId: project.id, limit: 10 })).items.length;
  const dueCards = async () =>
    (await learning.materialProgress({ materialIds: [material.id] }))[0]?.dueCards;
  const page = await learning.dueCards({ projectId: project.id, limit: 10 });

  expect(page.items).toHaveLength(1);
  expect(await learning.studySummary({ projectId: project.id })).toStrictEqual({
    dueToday: 1,
    lastStudiedAt: null,
    retry: null
  });
  await settings.saveReviewSettings({ newCardsPerDay: 2 });
  expect(await due()).toBe(2);
  expect(await dueCards()).toBe(2);
  await materials.archive({ id: material.id });
  expect(await dueCards()).toBe(0);
  await materials.unarchive({ id: material.id });
  await settings.saveReviewSettings({ newCardsPerDay: 1 });
  expect(await learning.materialProgress({ materialIds: [material.id] })).toStrictEqual([
    { materialId: material.id, items: 2, lastAttempt: null, dueCards: 1 }
  ]);
  const cardId = page.items[0]!.snapshot.card_id;

  expect(
    (await learning.reviewCard({ versionId: version.id, cardId, rating: 'good' })).schedule.reps
  ).toBe(1n);
  expect(
    (await learning.reviewHistory({ versionId: version.id, cardId, limit: 10 })).items
  ).toHaveLength(1);
  expect(await due()).toBe(0);
  expect(await dueCards()).toBe(0);
  const studied = await learning.studySummary({ projectId: project.id });

  expect(studied.dueToday).toBe(0);
  expect(studied.lastStudiedAt).not.toBeNull();
});
