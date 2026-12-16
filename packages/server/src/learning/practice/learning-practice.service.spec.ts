import { createBlock } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import * as s from '#core/database/index';
import { eq } from '#core/database/index';

import { openLearningApp } from '../../../test/testing/learning-service.ts';
import { PagesService } from '../../pages/pages.service.ts';

const invalid = expect.objectContaining({ kind: 'invalid_input' });

const meta = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

test('practice starts idempotently with two captured pending slots', async () => {
  const { app, database, learning, materials, projects, events } = await openLearningApp();
  const pages = app.get(PagesService);
  const project = await projects.create({ name: 'Practice' });
  const doc = await pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Document',
    document: {
      blocks: [
        createBlock({ type: 'paragraph', inlines: [{ type: 'text', text: 'Study', marks: [] }] })
      ],
      meta
    }
  });

  await pages.attachProject({ pageId: doc.id, projectId: project.id });
  const inputs = [{ kind: 'page' as const, versionId: doc.version!.id }];
  const first = await learning.startPractice({ projectId: project.id, inputs });
  const second = await learning.startPractice({ projectId: project.id, inputs });
  const slotId = first.slots[0]!.slotId;

  expect(first.epoch).toBe(second.epoch);
  await database.transaction(['learning'], async (tx) =>
    tx.orm
      .update(s.learning_practice_slots)
      .set({ failure_kind: 'config' })
      .where(eq(s.learning_practice_slots.id, slotId))
      .run()
  );
  expect((await learning.practice({ projectId: project.id })).slots[0]).toMatchObject({
    status: 'failed',
    failureKind: 'config'
  });
  expect(await learning.retryPracticeQuestion({ slotId })).toMatchObject({
    status: 'pending',
    slotId
  });
  await learning.retryPracticeQuestion({ slotId });
  expect(first.slots.map((slot) => slot.kind)).toStrictEqual(['choice', 'choice']);
  expect(first.slots.map((slot) => slot.slotId)).toStrictEqual(
    second.slots.map((slot) => slot.slotId)
  );
  expect(await events('PracticeSlotRequested')).toHaveLength(3);
  expect(await learning.stopPractice({ projectId: project.id })).toMatchObject({
    enabled: false,
    slots: []
  });
  await materials.openGenerationScope({ scopeId: first.epoch!, projectId: project.id });
  await expect(
    materials.requestMaterialGenerationAttemptOnce({
      requestId: slotId,
      generationEventId: slotId,
      request: {
        projectId: project.id,
        title: 'Question',
        kind: 'quiz',
        inputs,
        scopeId: first.epoch!,
        questionSpec: { count: 1, kind: 'choice' }
      }
    })
  ).rejects.toThrow(invalid);
  const restarted = await learning.startPractice({ projectId: project.id, inputs });

  expect(restarted.epoch).not.toBe(first.epoch);
  expect(restarted.slots).toHaveLength(2);
});
