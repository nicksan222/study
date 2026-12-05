import { projectIdSchema } from '@study/server/api';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi, test } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';

import { useSidebarSearch } from './use-sidebar-search.queries';

function createMocks() {
  return { search: vi.fn() };
}

let api: ReturnType<typeof createMocks>;

const project = projectIdSchema.parse(2n);

let cache: ReturnType<ClientTestContext['rpcTestTransport']>;

test.beforeEach(() => {
  api = createMocks();
  vi.useFakeTimers();
  api.search.mockResolvedValue({ hits: [] });
  cache = rpcTestTransport(async (_tag, input) => api.search(input));
});
test.afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function wrapper({ children }: { children: ReactNode }) {
  return <cache.wrapper>{children}</cache.wrapper>;
}

test('debounces the latest query and keeps server search scoped to the selected subject', async ({
  expect
}) => {
  const view = renderHook(
    ({ query }) =>
      useSidebarSearch({ query, project, global: false, canSearch: true, section: 'notes' }),
    { initialProps: { query: 'old' }, wrapper }
  );

  await act(async () => {
    await vi.advanceTimersByTimeAsync(199);
  });
  expect(api.search).not.toHaveBeenCalled();
  view.rerender({ query: ' newest ' });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(199);
  });
  expect(api.search).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(api.search).toHaveBeenCalledExactlyOnceWith({
    query: 'newest',
    project,
    limit: 30,
    kinds: ['note', 'message']
  });
});

test('cancels a pending debounce when its owner unmounts', async ({ expect }) => {
  const view = renderHook(
    () =>
      useSidebarSearch({
        query: 'notes',
        project,
        global: false,
        canSearch: true,
        section: 'notes'
      }),
    { wrapper }
  );

  view.unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(250);
  });
  expect(api.search).not.toHaveBeenCalled();
});

test('leaves document filtering local and removes subject restrictions from global search', async ({
  expect
}) => {
  const view = renderHook(
    ({ section }) =>
      useSidebarSearch({ query: 'notes', project, global: true, canSearch: true, section }),
    { initialProps: { section: 'practice' as 'practice' | 'notes' }, wrapper }
  );

  await act(async () => {
    await vi.advanceTimersByTimeAsync(250);
  });
  expect(api.search).not.toHaveBeenCalled();
  view.rerender({ section: 'notes' });
  await act(async () => {});
  expect(api.search).toHaveBeenCalledExactlyOnceWith({
    query: 'notes',
    project: undefined,
    limit: 30
  });
});
