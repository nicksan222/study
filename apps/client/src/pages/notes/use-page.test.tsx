import { noteIdSchema } from '@study/server/api';
import { renderHook } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as NotePageModule from './use-page.ts';

let usePage: typeof NotePageModule.usePage;

let noteId: bigint | undefined;

test.beforeEach(async ({ moduleMocks }) => {
  noteId = undefined;
  moduleMocks.use(
    vi.doMock('@tanstack/react-router', () => ({
      useParams: () => ({ noteId }),
      useSearch: () => ({}),
      useNavigate: () => vi.fn()
    }))
  );
  ({ usePage } = await import('./use-page.ts'));
});

test('preserves validated identity beyond JavaScript number precision and clears it on index', ({
  expect
}) => {
  const id = noteIdSchema.parse(9007199254740993n);

  noteId = id;
  const fixture = rpcTestTransport(async () => new Promise(() => {}));
  const { result, rerender, unmount } = renderHook(usePage, { wrapper: fixture.wrapper });

  expect(result.current.id).toBe(id);
  noteId = undefined;
  rerender();
  expect(result.current.id).toBeUndefined();
  unmount();
});
