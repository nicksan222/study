import { createTestApp } from '@study/server/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

test('a published flashcard set can be reopened through its material and version IDs', async () => {
  const app = await createTestApp();

  onTestFinished(() => app.close());
  const materials = app.client.materials;
  const created = await materials.create({
    title: 'Cell cycle',
    content: { kind: 'flashcards', cards: [{ front: 'What divides?', back: 'The nucleus.' }] },
    publish: true
  });

  await expect(materials.count({})).resolves.toBe(1n);
  await expect(materials.get({ id: created.id })).resolves.toEqual(created);
  await expect(materials.version({ id: created.version.id })).resolves.toEqual(created.version);
});
