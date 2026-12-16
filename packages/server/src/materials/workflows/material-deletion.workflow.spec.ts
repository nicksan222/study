import { createTestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import type { MaterialContentInput } from '../entities/material-content.entity.ts';
import { MaterialRetirementService } from '../material-retirement.service.ts';
import { MaterialsService } from '../materials.service.ts';

const flashcards = {
  kind: 'flashcards',
  cards: [{ front: 'What carries energy?', back: 'ATP' }]
} satisfies MaterialContentInput;

const invalid = expect.objectContaining({ kind: 'invalid_input' });

test('deletion requires the previewed token and completes through its workflow', async () => {
  await using app = await createTestApp();
  const materials = app.get(MaterialsService);
  const retirement = app.get(MaterialRetirementService);
  const material = await materials.create({ title: 'Doomed', content: flashcards, publish: true });
  const kept = await materials.create({ title: 'Kept', content: flashcards, publish: true });
  const preview = await retirement.previewDeletion({ materialId: material.id });

  await expect(
    retirement.requestDeletion({ materialId: material.id, token: `${preview.token}x` })
  ).rejects.toThrow(invalid);

  const requested = await retirement.requestDeletion({
    materialId: material.id,
    token: preview.token
  });

  expect(requested.status).toBe('pending');
  expect(requested.materialIds).toEqual([material.id]);
  await expect(
    retirement.requestDeletion({ materialId: material.id, token: preview.token })
  ).resolves.toEqual(requested);
  await expect(materials.version({ id: material.version.id })).rejects.toThrow(
    expect.objectContaining({ kind: 'not_found' })
  );
  await expect(
    materials.createVersion({ materialId: material.id, content: flashcards })
  ).rejects.toThrow(expect.objectContaining({ kind: 'not_found' }));
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: 'materials.deletion' });

  expect(runs).toHaveLength(1);
  await Promise.all(runs.map((run) => control.result(run.id)));
  expect((await retirement.deletion({ materialId: material.id })).status).toBe('completed');
  expect(await materials.count({ archived: false })).toBe(1n);
  expect((await materials.get({ id: kept.id })).title).toBe('Kept');
});
