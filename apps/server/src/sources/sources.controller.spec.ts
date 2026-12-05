import { sourceIdSchema } from '@study/contracts';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';

let app: TestApp;

beforeEach(async () => {
  app = await createTestApp();
});

afterEach(() => app.close());

test('procedures return sources, original bytes and typed failures', async () => {
  const sources = app.client.sources;
  const id = sourceIdSchema.parse(999n);
  const bytes = new TextEncoder().encode('a,b\n1,2\n');

  await expect(sources.get({ id })).rejects.toMatchObject({ kind: 'not_found' });
  expect(await sources.find({ id })).toBeNull();
  await expect(
    sources.addLink({ url: 'file:///etc/hosts', projectId: null })
  ).rejects.toMatchObject({ kind: 'invalid_input' });
  const created = await sources.create({ name: 'table.csv', bytes, projectId: null });

  expect(created).toMatchObject({ name: 'table.csv', origin: 'attachment' });
  expect(await sources.get({ id: created.id })).toStrictEqual(created);
  expect((await sources.sourceExport({ id: created.id })).bytes).toStrictEqual(bytes);
  expect(await sources.sourceProcessing({ id: created.id })).toMatchObject({
    sourceId: created.id,
    revision: 1
  });
  await expect(
    sources.requestProcessing({ id: created.id, expectedRevision: 2 })
  ).rejects.toMatchObject({ kind: 'invalid_input' });
  expect((await sources.previewDeletion({ id: created.id })).blockedBy).toStrictEqual([]);
  expect(await sources.delete({ id: created.id })).toBe(true);
  await expect(sources.get({ id: created.id })).rejects.toMatchObject({ kind: 'not_found' });
});
