import {
  StudyError,
  projectIdSchema,
  summarySchema,
  defaultWorkspacePreferences
} from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';
import {
  stringifySearchWith,
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider,
  Outlet
} from '@tanstack/react-router';

import type * as Api from '#client/lib/api/index.ts';
import type * as Harness from '#client/lib/api/testing.tsx';

import type * as Subject from './pages-sidebar';

let PagesSidebar: typeof Subject.PagesSidebar;

let rpcTestTransport: typeof Harness.rpcTestTransport;

let client: typeof Api.client;

const mockApi = (mock: test.Mock) => ({
  pages: mock.fn().mockResolvedValue({ items: [], nextCursor: null }),
  remove: mock.fn()
});

let api: ReturnType<typeof mockApi>;

const en = catalogs.english;

const project = projectIdSchema.parse(1n);

let preferences = defaultWorkspacePreferences;

const document = (id: bigint, overrides: Record<string, unknown> = {}) =>
  summarySchema.parse({
    id,
    title: `Document ${id}`,
    projectIds: [1n],
    description: `Description ${id}`,
    createdAt: 1n,
    updatedAt: id,
    archivedAt: null,
    headVersionId: id,
    sections: 0,
    ...overrides
  });

test.unit.beforeEach(async ({ mock }) => {
  api = mockApi(mock);
  preferences = defaultWorkspacePreferences;
  ({ PagesSidebar } = await import('./pages-sidebar'));
  // Module mocks reload the client, so the harness must share that fresh RPC context.
  ({ rpcTestTransport } = await import('#client/lib/api/testing.tsx'));
  ({ client } = await import('#client/lib/api/index.ts'));
});
test.unit.afterEach(({ cleanup }) => {
  cleanup();
});

function show({ render }: Pick<test.unit.Context, 'render'>) {
  const harness = rpcTestTransport(async (tag, input) => {
    if (tag === 'pages.list') return api.pages(input);

    if (tag === 'pages.delete') return api.remove(input);

    if (tag === 'settings.workspacePreferences') return preferences;

    throw new Error(tag);
  });

  const root = createRootRoute({
    component: () => (
      <>
        <PagesSidebar project={project} subjects={[]} />
        <Outlet />
      </>
    )
  });
  const index = createRoute({ getParentRoute: () => root, path: '/', component: () => null });
  const reader = createRoute({
    getParentRoute: () => root,
    path: '/practice/study-notes/$pageId',
    component: () => <p>Reader</p>
  });
  const router = createRouter({
    stringifySearch: stringifySearchWith(String),
    routeTree: root.addChildren([index, reader]),
    history: createMemoryHistory({ initialEntries: ['/'] })
  });

  render(
    <harness.wrapper>
      <RouterProvider router={router} />
    </harness.wrapper>
  );

  return { notify: harness.notify, router };
}

test.unit.stable(
  'shows only published, unarchived pages for the subject and opens their reader',
  async ({ userEvent, screen, expect, within, waitFor, act, render }) => {
    api.pages.mockResolvedValue({
      items: [
        document(1n),
        document(2n),
        document(3n, { headVersionId: null }),
        document(4n, { archivedAt: 5n }),
        document(5n, { projectIds: [2n] })
      ],
      nextCursor: null
    });
    const user = userEvent.setup();
    const { router, notify } = show({ render });
    const newest = await screen.findByRole('link', { name: /\bDocument 2\b/ });

    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      expect.stringContaining('Document 2'),
      expect.stringContaining('Document 1')
    ]);
    expect(api.pages).toHaveBeenCalledWith({
      projectId: project,
      archived: false,
      limit: 30,
      cursor: undefined
    });
    expect(newest).toHaveClass('study-note-row');
    expect(within(newest).getByText('Description 2')).toBeInTheDocument();
    expect(newest).toHaveAttribute('href', '/practice/study-notes/2?project=1');
    await user.click(newest);
    await waitFor(() => expect(router.state.location.pathname).toBe('/practice/study-notes/2'));
    expect(screen.getByRole('link', { name: /\bDocument 2\b/ })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(screen.getByRole('navigation', { name: en.SourcePage })).toBeVisible();
    await act(async () => {
      preferences = { ...defaultWorkspacePreferences, sidebarDensity: 'compact' };
      await notify();
    });
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /\bDocument 2\b/ })).toHaveAttribute(
        'data-layout',
        'compact'
      )
    );
  }
);

test.unit.stable(
  'shows an empty document list and picks up a newly published document after a server change hint',
  async ({ expect, screen, act, render }) => {
    const { notify } = show({ render });

    expect(await screen.findByText(en.PagesEmpty)).toBeInTheDocument();
    api.pages.mockResolvedValue({ items: [document(7n)], nextCursor: null });
    await act(async () => {
      await notify();
    });
    expect(await screen.findByRole('link', { name: /\bDocument 7\b/ })).toBeInTheDocument();
    expect(screen.queryByText(en.PagesEmpty)).not.toBeInTheDocument();
  }
);

test.unit.stable(
  'loads additional document pages without dropping the current rows',
  async ({ userEvent, screen, expect, render }) => {
    api.pages.mockImplementation(({ limit }) =>
      Promise.resolve(
        limit > 30
          ? { items: [document(2n), document(1n)], nextCursor: null }
          : { items: [document(2n)], nextCursor: 2n }
      )
    );
    const user = userEvent.setup();

    show({ render });
    await screen.findByRole('link', { name: /\bDocument 2\b/ });
    await user.click(screen.getByRole('button', { name: en.LibraryMore }));
    expect(await screen.findByRole('link', { name: /\bDocument 1\b/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /\bDocument 2\b/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: en.LibraryMore })).not.toBeInTheDocument();
  }
);

test.unit.stable(
  'keeps failed reads recoverable through retry',
  async ({ userEvent, expect, screen, render }) => {
    api.pages.mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();

    show({ render });
    expect(await screen.findByText(en.PagesLoadError)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: en.Retry }));
    expect(await screen.findByText(en.PagesEmpty)).toBeInTheDocument();
    expect(screen.queryByText(en.PagesLoadError)).not.toBeInTheDocument();
  }
);

test.unit.stable(
  'browses beyond one hundred rows in bounded live windows and returns to the newest window',
  async ({ userEvent, screen, waitFor, expect, render }) => {
    const items = Array.from({ length: 151 }, (_, index) => document(BigInt(151 - index)));

    api.pages.mockImplementation(({ limit, cursor }: { limit: number; cursor?: bigint }) => {
      const start = cursor === undefined ? 0 : items.findIndex((item) => item.id === cursor) + 1;
      const page = items.slice(start, start + limit);

      return Promise.resolve({
        items: page,
        nextCursor: start + limit < items.length ? (page.at(-1)?.id ?? null) : null
      });
    });
    const user = userEvent.setup();

    show({ render });
    await screen.findByRole('link', { name: /\bDocument 151\b/ });

    for (const limit of [60, 90, 100]) {
      await user.click(screen.getByRole('button', { name: en.LibraryMore }));
      await waitFor(() =>
        expect(api.pages).toHaveBeenCalledWith(expect.objectContaining({ limit }))
      );
      await screen.findByRole('link', { name: new RegExp(`\\bDocument ${152 - limit}\\b`) });
    }

    await user.click(screen.getByRole('button', { name: en.LibraryMore }));
    await screen.findByRole('link', { name: /\bDocument 51\b/ });
    expect(screen.queryByRole('link', { name: /\bDocument 151\b/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: en.LibraryPrevious }));
    await screen.findByRole('link', { name: /\bDocument 151\b/ });
    expect(screen.queryByRole('link', { name: /\bDocument 51\b/ })).toBeNull();
  }
);

test.unit.stable(
  'a committed list replacement updates membership and ordering without duplicate rows',
  async ({ screen, act, expect, render }) => {
    api.pages.mockResolvedValue({ items: [document(2n), document(1n)], nextCursor: null });
    const view = show({ render });

    await screen.findByRole('link', { name: /\bDocument 1\b/ });
    api.pages.mockResolvedValue({
      items: [document(3n), document(2n, { title: 'Renamed page' })],
      nextCursor: null
    });
    await act(() => view.notify());
    await screen.findByRole('link', { name: /\bRenamed page\b/ });
    expect(screen.queryByRole('link', { name: /\bDocument 1\b/ })).toBeNull();
    expect(
      screen
        .getAllByRole('link')
        .map((link) => link.querySelector('.study-note-title')?.textContent)
    ).toEqual(['Document 3', 'Renamed page']);
  }
);

test.unit.stable(
  'a committed cursor-anchor deletion resets the mounted window to a fresh authoritative first page',
  async ({ userEvent, screen, act, expect, render }) => {
    let items = Array.from({ length: 151 }, (_, index) => document(BigInt(151 - index)));
    const removed = new Set<bigint>();

    api.pages.mockImplementation(({ limit, cursor }: { limit: number; cursor?: bigint }) => {
      if (cursor !== undefined && removed.has(cursor))
        return Promise.reject(new StudyError('not_found', 'Cursor unavailable'));

      const start = cursor === undefined ? 0 : items.findIndex((item) => item.id === cursor) + 1;
      const page = items.slice(start, start + limit);

      return Promise.resolve({
        items: page,
        nextCursor: start + limit < items.length ? (page.at(-1)?.id ?? null) : null
      });
    });
    api.remove.mockImplementation(async ({ pageId }: { pageId: bigint }) => {
      removed.add(pageId);
      items = items.filter((item) => item.id !== pageId);
    });
    const user = userEvent.setup();

    show({ render });
    await screen.findByRole('link', { name: /\bDocument 151\b/ });

    for (const limit of [60, 90, 100]) {
      await user.click(screen.getByRole('button', { name: en.LibraryMore }));
      await screen.findByRole('link', { name: new RegExp(`\\bDocument ${152 - limit}\\b`) });
    }

    await user.click(screen.getByRole('button', { name: en.LibraryMore }));
    await screen.findByRole('link', { name: /\bDocument 51\b/ });
    await act(() => client.pages.delete({ pageId: document(52n).id, token: 'reviewed-anchor' }));
    await screen.findByRole('link', { name: /\bDocument 151\b/ });
    expect(screen.queryByRole('link', { name: /\bDocument 51\b/ })).toBeNull();
    expect(screen.queryByRole('button', { name: en.LibraryPrevious })).toBeNull();
    expect(api.remove).toHaveBeenCalledOnce();
  }
);
