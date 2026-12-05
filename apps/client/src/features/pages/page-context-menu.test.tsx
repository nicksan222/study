import { projectIdSchema } from '@study/server/api';
import {
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider,
  Outlet
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import type * as Harness from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import { authoredPage } from '../document-editing/test-support';
import type * as Subject from './page-context-menu';

let PageContextMenu: typeof Subject.PageContextMenu;

let rpcTestTransport: typeof Harness.rpcTestTransport;

const mockApi = () => ({ remove: vi.fn() });

let api: ReturnType<typeof mockApi>;

const document = authoredPage(5n, 'Text', 8n);

test.beforeEach(async ({ moduleMocks }) => {
  api = mockApi();
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  ({ PageContextMenu } = await import('./page-context-menu'));
  // Module mocks reload the client, so the harness must share that fresh RPC context.
  ({ rpcTestTransport } = await import('#client/lib/api/testing.tsx'));
});

test.afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function mount({ render }: Pick<ClientTestContext, 'render'>) {
  const harness = rpcTestTransport(async (tag, input) => {
    if (tag === 'pages.get') return document;

    if (tag === 'pages.delete') return api.remove(input);

    throw new Error(tag);
  });
  const root = createRootRoute({ component: Outlet });
  const home = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => (
      <PageContextMenu page={document} project={projectIdSchema.parse(2n)}>
        <a href="/practice/study-notes/5">Example document</a>
      </PageContextMenu>
    )
  });
  const reader = createRoute({
    getParentRoute: () => root,
    path: '/practice/study-notes/$pageId',
    component: () => <p>Editor</p>
  });
  const router = createRouter({
    routeTree: root.addChildren([home, reader]),
    history: createMemoryHistory({ initialEntries: ['/'] })
  });

  render(
    <harness.wrapper>
      <RouterProvider router={router} />
    </harness.wrapper>
  );

  return harness;
}

test('provides shared page actions and requires the existing delete confirmation before any removal', async ({
  expect
}) => {
  mount({ render });

  fireEvent.contextMenu(await screen.findByRole('link', { name: 'Example document' }));
  expect(await screen.findByRole('menuitem', { name: 'PageAskAI' })).toBeEnabled();
  expect(screen.getByRole('menuitem', { name: 'PageRename' })).toBeInTheDocument();
  expect(screen.getByRole('menuitem', { name: 'ReaderHistory' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('menuitem', { name: 'PageDeleteAction' }));
  expect(
    await screen.findByRole('alertdialog', { name: 'AuthoredPageDelete' })
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'AuthoredPageRetirementConfirm' })).toBeDisabled();
  expect(api.remove).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(api.remove).not.toHaveBeenCalled();
});
