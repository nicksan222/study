import type { MaterialContentInput } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { createTestApp } from '../../../test/testing/create-test-app.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
import { eq, material_flashcard_entries } from '../../core/database/index.ts';
import { OutboxDispatcher } from '../../core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../../core/workflows/workflow-control.service.ts';
import { MaterialRetirementService } from '../material-retirement.service.ts';
import { MaterialsService } from '../materials.service.ts';

const cards = {
  kind: 'flashcards',
  cards: [{ front: 'What carries energy?', back: 'ATP' }]
} satisfies MaterialContentInput;

test('prunes the exact previewed history and retains the latest published content', async () => {
  await using app = await createTestApp();
  const materials = app.get(MaterialsService);
  const retirement = app.get(MaterialRetirementService);
  const material = materials.create({
    title: 'Cell energy',
    content: cards,
    publish: true
  });
  const latest = materials.createVersion({
    materialId: material.id,
    content: cards,
    publish: true
  });
  const scope = { materialId: material.id, policy: { keepLatest: 1 } };
  const preview = await retirement.previewHistoryPrune(scope);
  const operationId = crypto.randomUUID();

  expect(preview.candidateIds).toEqual([material.version.id]);
  expect(preview.protected).toEqual([{ versionId: latest.id, reason: 'keep_latest' }]);
  await expect(
    retirement.requestHistoryPrune({
      ...scope,
      operationId,
      token: preview.token,
      candidateIds: preview.candidateIds
    })
  ).resolves.toMatchObject({ status: 'pending', attempt: 1 });
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: 'materials.history' });

  expect(runs).toHaveLength(1);
  await control.result(runs[0]!.id);
  expect(retirement.historyPrune({ operationId })).toMatchObject({
    status: 'completed',
    candidateIds: [material.version.id]
  });
  expect(materials.versions({ materialId: material.id, limit: 10 }).items).toMatchObject([
    { id: latest.id, status: 'published' },
    { id: material.version.id, availability: 'unavailable' }
  ]);
  expect(materials.version({ id: latest.id })).toMatchObject({ content: cards });
  expect(
    app
      .get(DatabaseService)
      .read((tx) =>
        tx.orm
          .select()
          .from(material_flashcard_entries)
          .where(eq(material_flashcard_entries.version_id, material.version.id))
          .all()
      )
  ).toEqual([]);
});
