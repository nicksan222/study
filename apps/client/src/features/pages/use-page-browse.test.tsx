import { projectIdSchema, summarySchema } from '@study/server/api';
import { act, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import type { client } from '#client/lib/api/index.ts';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import { usePageBrowse } from './use-page-browse';

test('changing the page browser owner discards a slower previous-owner snapshot', async ({
  expect
}) => {
  const first = projectIdSchema.parse(1n);
  const second = projectIdSchema.parse(2n);
  const page = (id: bigint) =>
    summarySchema.parse({
      id,
      title: `Page ${id}`,
      description: null,
      projectIds: [id],
      createdAt: 1n,
      updatedAt: 1n,
      archivedAt: null,
      headVersionId: id,
      sections: 0
    });
  let release!: () => void;
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  const read = vi.fn(async (input: Parameters<typeof client.pages.list>[0]) => {
    if (input.projectId === first) await slow;

    return { items: [page(input.projectId ?? second)], nextCursor: null };
  });
  const harness = rpcHandlersTransport({ 'pages.list': read });
  const view = renderHook(({ project }) => usePageBrowse(project), {
    initialProps: { project: first },
    wrapper: harness.wrapper
  });

  await waitFor(() =>
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ projectId: first }))
  );
  view.rerender({ project: second });
  await waitFor(() => expect(view.result.current.query.data?.items[0]?.title).toBe('Page 2'));
  await act(async () => {
    release();
    await slow;
  });
  expect(view.result.current.query.data?.items[0]?.title).toBe('Page 2');
  expect(view.result.current.navigation.cursor).toBeUndefined();
  expect(view.result.current.navigation.limit).toBe(30);
});
