import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as __MockType0 from '../document-editing/test-support';
import type * as __MockType1 from './note-page-metadata.queries';

let material: typeof __MockType0.authoredPage;

let usePageMetadata: typeof __MockType1.usePageMetadata;

let api: ReturnType<typeof createMockState>['api'];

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

function createMockState() {
  return {
    api: (() => ({ description: vi.fn() }))()
  };
}

test.beforeEach(async () => {
  const __mockState = createMockState();

  api = __mockState.api;

  const __mockModule0 = await import('../document-editing/test-support');

  material = __mockModule0.authoredPage;
  const __mockModule1 = await import('./note-page-metadata.queries');

  usePageMetadata = __mockModule1.usePageMetadata;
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
