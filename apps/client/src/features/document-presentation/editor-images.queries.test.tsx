import { contentSnapshotIdSchema, sourceIdSchema, createBlock } from '@study/server/api';
import { act, render, waitFor } from '@testing-library/react';
import { createRef, useImperativeHandle } from 'react';
import { vi, test } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';

import { blankDocument } from '../document-editing/test-support';
import { useDocumentEditorImages } from './editor-images.queries';

test('resolves the exact revision and revokes its preview after availability fails', async ({
  expect
}) => {
  const sourceId = sourceIdSchema.parse(17n);
  const exportRevision = vi.fn().mockResolvedValue({
    sourceId,
    revision: 1n,
    name: 'diagram.png',
    mime: 'image/png',
    bytes: new Uint8Array([1, 2, 3])
  });

  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:exact-image');
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag === 'sources.exportRevision') return exportRevision(input);

    throw new Error(`Unexpected ${tag}`);
  });
  const document = {
    ...blankDocument(),
    blocks: [createBlock({ type: 'image', sourceId, revision: 1, alt: 'Diagram' })]
  };
  const images = createRef<ReturnType<typeof useDocumentEditorImages>>();

  function Probe() {
    const latest = useDocumentEditorImages(document, contentSnapshotIdSchema.parse(1n));

    useImperativeHandle(images, () => latest, [latest]);

    return <>{latest.subscriptions}</>;
  }

  render(<Probe />, { wrapper: fixture.wrapper });
  await waitFor(() => expect(images.current?.urls['17:1']).toBe('blob:exact-image'));
  expect(exportRevision).toHaveBeenCalledWith({ sourceId, revision: 1n });
  exportRevision.mockRejectedValue(new Error('Unavailable revision'));
  await act(async () => {
    await fixture.notify();
  });
  await waitFor(() => expect(images.current?.urls['17:1']).toBeUndefined());
  expect(revoke).toHaveBeenCalledWith('blob:exact-image');
  expect(images.current?.error).toBeDefined();
});
