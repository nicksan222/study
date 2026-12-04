import { pageIdSchema, pageVersionIdSchema } from '@study/contracts';
import { test } from '@study/testing';
import type { ReactNode } from 'react';

import type * as Harness from '#client/lib/api/testing.tsx';

import type * as Subject from './pages-page';

let PracticeStudyNotes: typeof Subject.PracticeStudyNotes;

let rpcTestTransport: typeof Harness.rpcTestTransport;

const mockApi = (mock: test.Mock) => ({ pages: mock.fn() });

let api: ReturnType<typeof mockApi>;

test.unit.beforeEach(async ({ mock }) => {
  api = mockApi(mock);
  mock('#client/lib/i18n.tsx', () => ({
    useI18n: () => ({ t: (key: string) => key, date: () => 'today' })
  }));
  mock('@tanstack/react-router', () => ({
    useSearch: () => ({}),
    Link: ({ children }: { children: ReactNode }) => (
      <a href="/practice/study-notes/1">{children}</a>
    )
  }));
  mock('#client/features/pages/page-context-menu', () => ({
    PageContextMenu: ({ children }: { children: ReactNode }) => children
  }));
  mock('#client/features/pages/merge', () => ({ PageMerges: () => null }));
  ({ PracticeStudyNotes } = await import('./pages-page'));
  // Module mocks reload the client, so the harness must share that fresh RPC context.
  ({ rpcTestTransport } = await import('#client/lib/api/testing.tsx'));
});

test.unit.afterEach(({ cleanup, vi }) => {
  cleanup();
  vi.clearAllMocks();
});

test.unit.stable(
  'pages open directly without a selection button',
  async ({ render, screen, expect }) => {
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
          typeof input === 'object' && input !== null && 'archived' in input
            ? input.archived
            : false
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
  }
);

test.unit.stable(
  'archived pages can be browsed without selecting them for another merge',
  async ({ userEvent, render, screen, expect }) => {
    api.pages.mockResolvedValue({ items: [], nextCursor: null });
    const harness = rpcTestTransport(async (tag, input) => {
      if (tag === 'pages.list')
        return api.pages(
          typeof input === 'object' && input !== null && 'archived' in input
            ? input.archived
            : false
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
  }
);
