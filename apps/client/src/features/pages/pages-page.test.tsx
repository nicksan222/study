import { pageIdSchema, pageVersionIdSchema } from '@study/server/api';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { vi } from 'vite-plus/test';

import type * as Harness from '#client/lib/api/testing.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as Subject from './pages-page';

let PracticeStudyNotes: typeof Subject.PracticeStudyNotes;

let rpcTestTransport: typeof Harness.rpcTestTransport;

const mockApi = () => ({ pages: vi.fn() });

let api: ReturnType<typeof mockApi>;

test.beforeEach(async ({ moduleMocks }) => {
  api = mockApi();
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => ({ t: (key: string) => key, date: () => 'today' })
    }))
  );
  moduleMocks.use(
    vi.doMock('@tanstack/react-router', () => ({
      useSearch: () => ({}),
      Link: ({ children }: { children: ReactNode }) => (
        <a href="/practice/study-notes/1">{children}</a>
      )
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/features/pages/page-context-menu', () => ({
      PageContextMenu: ({ children }: { children: ReactNode }) => children
    }))
  );
  moduleMocks.use(vi.doMock('#client/features/pages/merge', () => ({ PageMerges: () => null })));
  ({ PracticeStudyNotes } = await import('./pages-page'));
  // Module mocks reload the client, so the harness must share that fresh RPC context.
  ({ rpcTestTransport } = await import('#client/lib/api/testing.tsx'));
});

test.afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test('pages open directly without a selection button', async ({ expect }) => {
  const pages = [1n, 2n].map((id) => ({
    id: pageIdSchema.parse(id),
    title: id === 1n ? 'First' : 'Second',
    description: null,
    headVersionId: pageVersionIdSchema.parse(id),
    sections: 0,
    createdAt: 1n,
    updatedAt: 1n,
    archivedAt: null,
    projectIds: []
  }));

  api.pages.mockImplementation((archived: boolean) =>
    Promise.resolve({ items: archived ? [] : pages, nextCursor: null })
  );
  const harness = rpcTestTransport(async (tag, input) => {
    if (tag === 'pages.list')
      return api.pages(
        typeof input === 'object' && input !== null && 'archived' in input ? input.archived : false
      );

    throw new Error(tag);
  });

  render(
    <harness.wrapper>
      <PracticeStudyNotes />
    </harness.wrapper>
  );
  await screen.findByText('First');
  expect(screen.getByRole('link', { name: /First/ })).toBeVisible();
});

test('archived pages can be browsed without selecting them for another merge', async ({
  expect
}) => {
  api.pages.mockResolvedValue({ items: [], nextCursor: null });
  const harness = rpcTestTransport(async (tag, input) => {
    if (tag === 'pages.list')
      return api.pages(
        typeof input === 'object' && input !== null && 'archived' in input ? input.archived : false
      );

    throw new Error(tag);
  });
  const user = userEvent.setup();

  render(
    <harness.wrapper>
      <PracticeStudyNotes />
    </harness.wrapper>
  );
  await user.click(screen.getByRole('button', { name: 'PagesArchived' }));
  await screen.findByText('PagesArchivedEmpty');
  expect(api.pages).toHaveBeenCalledWith(true);
});
