import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';

import { sql } from '#core/database/index';
import { expectRejectedBackup } from '#test/backup-assertions';

import { sourceIdSchema } from '../api/ids.ts';

let app: TestApp;

beforeEach(async () => {
  app = await createTestApp();
});

afterEach(() => app.close());

test('backups reject sources whose original bytes disagree with the recorded digest', async () => {
  const encode = (value: string) => new TextEncoder().encode(value);
  const source = await app.client.sources.create({
    name: 'notes.txt',
    bytes: encode('one'),
    projectId: null
  });

  const { intact, backups } = await expectRejectedBackup(app, async (tx) => {
    await tx.orm.run(
      sql`UPDATE source_blobs SET bytes = ${encode('two')} WHERE source_id = ${source.id}`
    );
  });

  expect(backups).toStrictEqual([{ ...intact, schemaCompatible: true }]);
});

test('publishes the text and PDF input types accepted by the ChatGPT conversion strategy', async () => {
  const strategies = await app.client.sources.conversionStrategies({});

  expect(strategies).toContainEqual(
    expect.objectContaining({ id: 'chatgpt', supportedInputs: ['text', 'pdf'] })
  );
});

test('procedures return sources, original bytes and typed failures', async () => {
  const sources = app.client.sources;
  const id = sourceIdSchema.parse(999n);
  const bytes = new TextEncoder().encode('a,b\n1,2\n');

  await expect(sources.get({ id })).rejects.toMatchObject({ kind: 'not_found' });
  await expect(sources.preview({ id: 0n })).rejects.toMatchObject({ kind: 'invalid_input' });
  await expect(sources.currentExtraction({ id: 0n })).rejects.toMatchObject({
    kind: 'invalid_input'
  });
  expect(await sources.find({ id })).toBeNull();

  for (const url of ['file:///etc/hosts', 'https://user:pass@example.test/'])
    await expect(sources.addLink({ url, projectId: null })).rejects.toMatchObject({
      kind: 'invalid_input'
    });

  expect((await sources.list({ limit: 10 })).items).toStrictEqual([]);
  const link = await sources.addLink({ url: ' https://example.test/page ', projectId: null });

  expect(link).toMatchObject({
    name: 'https://example.test/page',
    uri: 'https://example.test/page'
  });
  await sources.delete({ id: link.id });
  const created = await sources.create({ name: 'table.csv', bytes, projectId: null });

  expect(created).toMatchObject({ name: 'table.csv', origin: 'attachment' });
  expect(await sources.get({ id: created.id })).toStrictEqual(created);
  expect(await sources.preview({ id: created.id })).toStrictEqual({
    kind: 'table',
    columns: 2,
    rows: [
      ['a', 'b'],
      ['1', '2']
    ],
    limited: false
  });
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
