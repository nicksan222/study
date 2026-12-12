import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import { authoredPage as material } from '../document-editing/test-support';
import { usePageMetadata } from './note-page-metadata.queries';

let api: ReturnType<typeof createApi>;

function mount({
  rpcTestTransport,
  renderHook
}: Pick<ClientTestContext, 'rpcTestTransport' | 'renderHook'>) {
  const fixture = rpcTestTransport(async (_tag, input) => api.description(input));
  const original = { ...material(), description: 'Original summary' };

  return {
    original,
    ...renderHook(() => usePageMetadata(original), { wrapper: fixture.wrapper })
  };
}

function createApi() {
  return { description: vi.fn() };
}

test.beforeEach(() => {
  api = createApi();
});

test.beforeEach(() => {
  vi.resetAllMocks();
  api.description.mockResolvedValue(material());
});
test.afterEach(() => {
  cleanup();
});

test('updates document metadata with the expected stored description and trimmed title', async ({
  expect
}) => {
  const view = mount({ rpcTestTransport, renderHook });

  act(() => {
    view.result.current.setTitle('  Lecture notes  ');
    view.result.current.setDescription('  Study this tomorrow  ');
  });
  act(() => view.result.current.save());
  await waitFor(() =>
    expect(api.description).toHaveBeenCalledWith({
      id: view.original.id,
      expectedDescription: 'Original summary',
      description: 'Study this tomorrow',
      expectedTitle: view.original.title,
      title: 'Lecture notes'
    })
  );
});

test('keeps edits on a description conflict and does not rename the material', async ({
  expect
}) => {
  const view = mount({ rpcTestTransport, renderHook });

  api.description.mockRejectedValue(new Error('conflict'));
  act(() => {
    view.result.current.setDescription('My summary');
  });
  act(() => view.result.current.save());
  await waitFor(() => expect(view.result.current.mutation.isError).toBe(true));
  expect(view.result.current.description).toBe('My summary');
  expect(view.result.current.title).toBe(view.original.title);
});
