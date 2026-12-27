import { createTestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

test('previews a provider import over RPC, retains warnings and returns typed lifecycle failures', async () => {
  await using app = await createTestApp();
  const integrations = app.client.integrations;
  const files = [
    {
      path: 'Cells.md',
      content: new TextEncoder().encode('# Cells\n\nSee [[Missing]].').toBase64()
    }
  ];

  expect(await integrations.providers({})).toContainEqual({
    id: 'obsidian',
    capabilities: ['import'],
    source: { kind: 'folder' }
  });
  await expect(
    integrations.previewImport({ providerId: 'missing', sourceKey: 'Study', files })
  ).rejects.toMatchObject({ kind: 'unsupported' });

  const preview = await integrations.previewImport({
    providerId: 'obsidian',
    sourceKey: ' Study ',
    files
  });

  expect(preview).toMatchObject({
    sourceKey: 'Study',
    status: 'preview',
    items: [{ key: 'Cells.md', title: 'Cells', noteId: null }],
    warnings: [{ code: 'missing_link', path: 'Cells.md', target: 'Missing' }]
  });
  await expect(integrations.import({ id: preview.id })).resolves.toStrictEqual(preview);
  await expect(
    integrations.startImport({ id: preview.id, excludedKeys: ['other.md'] })
  ).rejects.toMatchObject({ kind: 'invalid_input' });
  await expect(integrations.cancelImport({ id: preview.id })).resolves.toMatchObject({
    status: 'cancelled',
    attempt: 0
  });
  await expect(integrations.imports({ limit: 1 })).resolves.toMatchObject([
    { id: preview.id, status: 'cancelled' }
  ]);
  await expect(integrations.retryImport({ id: preview.id })).rejects.toMatchObject({
    kind: 'invalid_input'
  });
});
