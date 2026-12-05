import { createBlock } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { openLearningApp } from '../../../test/testing/learning-service.ts';
import * as s from '../../core/database/index.ts';
import { eq } from '../../core/database/index.ts';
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
  const project = projects.create({ name: 'Practice' });
  const doc = pages.create({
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

  pages.attachProject({ pageId: doc.id, projectId: project.id });
  const inputs = [{ kind: 'page' as const, versionId: doc.version!.id }];
  const first = learning.startPractice({ projectId: project.id, inputs });
  const second = learning.startPractice({ projectId: project.id, inputs });
  const slotId = first.slots[0]!.slotId;

  expect(first.epoch).toBe(second.epoch);
  database.transaction(['learning'], (tx) =>
    tx.orm
      .update(s.learning_practice_slots)
      .set({ failure_kind: 'config' })
      .where(eq(s.learning_practice_slots.id, slotId))
      .run()
  );
  expect(learning.practice({ projectId: project.id }).slots[0]).toMatchObject({
    status: 'failed',
    failureKind: 'config'
  });
  expect(learning.retryPracticeQuestion({ slotId })).toMatchObject({ status: 'pending', slotId });
  learning.retryPracticeQuestion({ slotId });
  expect(first.slots.map((slot) => slot.kind)).toStrictEqual(['choice', 'choice']);
  expect(first.slots.map((slot) => slot.slotId)).toStrictEqual(
    second.slots.map((slot) => slot.slotId)
  );
  expect(events('PracticeSlotRequested')).toHaveLength(3);
  expect(learning.stopPractice({ projectId: project.id })).toMatchObject({
    enabled: false,
    slots: []
  });
  materials.openGenerationScope({ scopeId: first.epoch!, projectId: project.id });
  expect(() =>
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
  ).toThrow(invalid);
  const restarted = learning.startPractice({ projectId: project.id, inputs });

  expect(restarted.epoch).not.toBe(first.epoch);
  expect(restarted.slots).toHaveLength(2);
});
