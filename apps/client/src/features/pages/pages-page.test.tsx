import { pageIdSchema, pageVersionIdSchema } from '@study/contracts';
import { test } from '@study/testing';
import type { ReactNode } from 'react';

import type * as __MockType0 from './pages-page';

let PracticeStudyNotes: typeof __MockType0.PracticeStudyNotes;

let api: ReturnType<typeof createMockState>['api'];

function createMockState(mock: test.Mock) {
  return {
    api: (() => ({ pages: mock.fn() }))()
  };
}

test.unit.beforeEach(async ({ mock }) => {
  const __mockState = createMockState(mock);

  api = __mockState.api;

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
  const __mockModule0 = await import('./pages-page');

  PracticeStudyNotes = __mockModule0.PracticeStudyNotes;
});

test.unit.afterEach(({ cleanup, vi }) => {
  cleanup();
  vi.clearAllMocks();
});

test.unit.stable(
  'pages open directly without a selection button',
  async ({ rpcTestTransport, render, screen, expect }) => {
    const pages = [1n, 2n].map((id) => ({
      id: pageIdSchema.make(id),
      title: id === 1n ? 'First' : 'Second',
      description: null,
      headVersionId: pageVersionIdSchema.make(id),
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
      if (tag === 'pages.pages')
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
    expect(screen.queryByRole('button', { name: 'PagesSelect' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /First/ })).toBeVisible();
  }
);

test.unit.stable(
  'archived pages can be browsed without selecting them for another merge',
  async ({ rpcTestTransport, userEvent, render, screen, expect }) => {
    api.pages.mockResolvedValue({ items: [], nextCursor: null });
    const harness = rpcTestTransport(async (tag, input) => {
      if (tag === 'pages.pages')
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
    expect(screen.queryByRole('button', { name: 'PagesSelect' })).not.toBeInTheDocument();
  }
);
