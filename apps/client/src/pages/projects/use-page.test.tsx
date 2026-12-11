import { renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as ProjectPageModule from './use-page.ts';

let usePage: typeof ProjectPageModule.usePage;

let project: string | undefined;

test.beforeEach(async ({ moduleMocks }) => {
  project = undefined;
  moduleMocks.use(vi.doMock('@tanstack/react-router', () => ({ useSearch: () => ({ project }) })));
  ({ usePage } = await import('./use-page.ts'));
});

test('preserves subject precision and clears the unselected workspace', ({ expect }) => {
  project = '9007199254740993';
  const fixture = rpcTestTransport(async () => new Promise(() => {}));
  const { result, rerender, unmount } = renderHook(usePage, { wrapper: fixture.wrapper });

  expect(result.current.project).toBe(9007199254740993n);
  project = undefined;
  rerender();
  expect(result.current.project).toBeUndefined();
  expect(result.current.noSubjects).toBe(false);
  unmount();
});

test('reports a workspace without subjects', async ({ expect }) => {
  const fixture = rpcTestTransport(async () => ({ items: [], next: null }));
  const { result, unmount } = renderHook(usePage, { wrapper: fixture.wrapper });

  await waitFor(() => expect(result.current.noSubjects).toBe(true));
  unmount();
});
