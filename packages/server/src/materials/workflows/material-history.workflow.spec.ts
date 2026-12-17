import { createTestApp } from '@study/server/testing';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { material_flashcard_entries } from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import type { MaterialContentInput } from '../entities/material-content.entity.ts';
import { MaterialRetirementService } from '../material-retirement.service.ts';
import { MaterialsService } from '../materials.service.ts';

const cards = {
  kind: 'flashcards',
  cards: [{ front: 'What carries energy?', back: 'ATP' }]
} satisfies MaterialContentInput;

test('previews UTF-8 bytes for each selected quiz body column', async () => {
  await using app = await createTestApp();
  const materials = app.get(MaterialsService);
  const content = {
    kind: 'quiz',
    questions: [
      {
        kind: 'single_choice',
        prompt: 'Città?',
        explanation: 'È in Italia.',
        choices: [
          { text: 'Forlì', isCorrect: true },
          { text: 'Zürich', isCorrect: false }
        ]
      },
      {
        kind: 'ordering',
        prompt: 'Ordina.',
        explanation: 'Per orario.',
        items: [{ text: '☀️' }, { text: '🌙' }]
      },
      {
        kind: 'open',
        prompt: 'Perché?',
        explanation: 'Spiega.',
        referenceAnswer: 'Più energia.'
      }
    ]
  } satisfies MaterialContentInput;
  const material = await materials.create({
    title: 'Mixed quiz',
    content,
    language: 'it',
    publish: true
  });

  await materials.createVersion({ materialId: material.id, content, publish: true });

  const preview = await app.get(MaterialRetirementService).previewHistoryPrune({
    materialId: material.id,
    policy: { keepLatest: 1 }
  });

  expect(preview.candidateIds).toEqual([material.version.id]);
  expect(preview.removedBodyBytes).toBe(
    BigInt(
      Buffer.byteLength(
        'itCittà?È in Italia.ForlìZürichOrdina.Per orario.☀️🌙Perché?Spiega.Più energia.'
      )
    )
  );
});

test('prunes the exact previewed history and retains the latest published content', async () => {
  await using app = await createTestApp();
  const materials = app.get(MaterialsService);
  const retirement = app.get(MaterialRetirementService);
  const material = await materials.create({
    title: 'Cell energy',
    content: cards,
    publish: true
  });
  const latest = await materials.createVersion({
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
  expect(await retirement.historyPrune({ operationId })).toMatchObject({
    status: 'completed',
    candidateIds: [material.version.id]
  });
  expect((await materials.versions({ materialId: material.id, limit: 10 })).items).toMatchObject([
    { id: latest.id, status: 'published' },
    { id: material.version.id, availability: 'unavailable' }
  ]);
  expect(await materials.version({ id: latest.id })).toMatchObject({ content: cards });
  expect(
    await app
      .get(DatabaseService)
      .read(async (tx) =>
        tx
          .select()
          .from(material_flashcard_entries)
          .where(eq(material_flashcard_entries.version_id, material.version.id))
          .all()
      )
  ).toEqual([]);
});
