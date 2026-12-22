import {
  StudyError,
  noteIdSchema,
  noteSchema,
  defaultAppearancePreferences,
  defaultWorkspacePreferences
} from '@study/server/api';
import { WorkspaceCard } from '@study/ui';
import {
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  stringifySearchWith,
  Outlet,
  RouterProvider
} from '@tanstack/react-router';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor
} from '@testing-library/react';
import { vi } from 'vite-plus/test';

import type * as SidebarNoteDraftsModule from '#client/app/shell/sidebar-note-drafts.tsx';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type { starterTransfer as starterTransferCell } from './body-autosave.queries';
import type * as StartModule from './start';
import type * as StartDraftsQueriesModule from './start-drafts.queries';
import type * as WorkbenchQueriesModule from './workbench.queries';

let SidebarNoteDrafts: typeof SidebarNoteDraftsModule.SidebarNoteDrafts;

let NoteStart: typeof StartModule.NoteStart;

let startDraftsQueries: typeof StartDraftsQueriesModule;

let starterTransfer: typeof starterTransferCell;

let useWorkbench: typeof WorkbenchQueriesModule.useWorkbench;

let api: ReturnType<typeof createApi>;

const id = noteIdSchema.parse(10n);

function mount({
  rpcHandlersTransport,
  render
}: Pick<ClientTestContext, 'rpcHandlersTransport' | 'render'>) {
  const fixture = rpcHandlersTransport({
    'notes.createUntitledNote': ({ project, initialMessage }) =>
      api.create(project, initialMessage),
    'notes.list': async () => ({ items: [], next: null }),
    'notes.thread': async () => ({ items: [], next: null }),
    'settings.appearancePreferences': async () => defaultAppearancePreferences,
    'sources.list': async () => ({ items: [], next: null }),
    'projects.list': async () => ({ items: [], next: null }),
    'settings.workspacePreferences': async () => defaultWorkspacePreferences
  });
  const Provider = fixture.wrapper;

  const root = createRootRoute({
    validateSearch: (search: Record<string, unknown>) => ({
      project: typeof search.project === 'string' ? search.project : undefined
    }),
    component: () => (
      <>
        <SidebarNoteDrafts subjects={[]} project={undefined} />
        <Outlet />
      </>
    )
  });
  const start = createRoute({
    getParentRoute: () => root,
    path: '/notes',
    component: () => (
      <WorkspaceCard.Provider>
        <NoteStart />
      </WorkspaceCard.Provider>
    )
  });
  const saved = createRoute({
    getParentRoute: () => root,
    path: '/notes/$noteId',
    component: () => <p>Saved note</p>
  });
  const pages = createRoute({
    getParentRoute: () => root,
    path: '/practice/study-notes',
    component: () => <p>Pages</p>
  });
  const router = createRouter({
    parseSearch: (value) => Object.fromEntries(new URLSearchParams(value)),
    stringifySearch: stringifySearchWith(String),
    routeTree: root.addChildren([start, saved, pages]),
    history: createMemoryHistory({ initialEntries: ['/notes?project=1'] })
  });
  const view = render(
    <Provider>
      <RouterProvider router={router} />
    </Provider>
  );

  return { router, wrapper: Provider, ...view };
}

function createApi() {
  return { create: vi.fn() };
}

test.beforeEach(async ({ moduleMocks }) => {
  api = createApi();

  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  moduleMocks.use(
    vi.doMock('#client/features/note-workspace/note-editor', () => ({
      NoteEditor: ({
        label,
        value,
        onChange
      }: {
        label: string;
        value: string;
        onChange: (text: string) => void;
      }) => (
        <textarea
          aria-label={label}
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      )
    }))
  );
  ({ SidebarNoteDrafts } = await import('#client/app/shell/sidebar-note-drafts.tsx'));
  ({ NoteStart } = await import('./start'));
  startDraftsQueries = await import('./start-drafts.queries');
  ({ starterTransfer } = await import('./body-autosave.queries'));
  ({ useWorkbench } = await import('./workbench.queries'));
});

// Starter drafts live for the whole client session, so every case begins by discarding them.
test.beforeEach(() => {
  vi.resetAllMocks();

  for (const scope of startDraftsQueries.startDrafts.get())
    startDraftsQueries.dismissStartDraft(scope);
});
test.afterEach(() => {
  cleanup();
});

test('switching subjects before the idle save preserves independent drafts', async ({ expect }) => {
  const { router } = mount({ rpcHandlersTransport, render });
  const input = await screen.findByRole('textbox', { name: 'NoteCompose' });

  fireEvent.change(input, { target: { value: 'Math draft' } });
  await act(async () => {
    await router.navigate({ to: '/notes', search: { project: '2' } });
  });
  expect(screen.getByRole('textbox', { name: 'NoteCompose' })).toHaveValue('');
  fireEvent.change(screen.getByRole('textbox', { name: 'NoteCompose' }), {
    target: { value: 'History draft' }
  });
  await act(async () => {
    await router.navigate({ to: '/notes', search: { project: '1' } });
  });
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: 'NoteCompose' })).toHaveValue('Math draft')
  );
  expect(startDraftsQueries.startDrafts.get()).toEqual(['2', '1']);
  expect(api.create).not.toHaveBeenCalled();
  expect(startDraftsQueries.startDraft(startDraftsQueries.startDraftKey('1')).get()).toBe(
    'Math draft'
  );
  expect(startDraftsQueries.startDraft(startDraftsQueries.startDraftKey('2')).get()).toBe(
    'History draft'
  );
});

test('idle autosave creates once and hands later typing to the saved notebook', async ({
  expect
}) => {
  let resolve!: (value: unknown) => void;

  api.create.mockImplementation(
    () =>
      new Promise((accept) => {
        resolve = accept;
      })
  );
  mount({ rpcHandlersTransport, render });
  const input = await screen.findByRole('textbox', { name: 'NoteCompose' });

  fireEvent.change(input, { target: { value: 'Lecture notes' } });
  await waitFor(() =>
    expect(api.create).toHaveBeenCalledExactlyOnceWith(1n, {
      notebookBody: true,
      text: 'Lecture notes'
    })
  );
  fireEvent.change(input, { target: { value: 'Newer notes' } });
  await act(async () =>
    resolve(
      noteSchema.parse({
        id,
        title: 'Lecture',
        titleSource: 'user',
        archivedAt: null,
        projectIds: [1n],
        createdAt: 1n,
        updatedAt: 1n
      })
    )
  );
  await screen.findByText('Saved note');
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(startDraftsQueries.startDraft(startDraftsQueries.startDraftKey('1')).get()).toBe('');
  expect(startDraftsQueries.startDrafts.get()).toEqual([]);
  expect(starterTransfer(id).get()).toMatchObject({
    submitted: 'Lecture notes',
    text: 'Newer notes'
  });
});

test('writing without a pause still saves the draft', async ({ expect }) => {
  api.create.mockReturnValue(new Promise(() => {}));
  mount({ rpcHandlersTransport, render });
  const input = await screen.findByRole('textbox', { name: 'NoteCompose' });

  vi.useFakeTimers();

  try {
    for (let typed = 1; typed <= 10; typed += 1) {
      fireEvent.change(input, { target: { value: 'a'.repeat(typed) } });
      await act(() => vi.advanceTimersByTimeAsync(300));
    }
  } finally {
    vi.useRealTimers();
  }

  expect(api.create).toHaveBeenCalledOnce();
});

test('the saved note takes over the materials opened beside its draft', async ({ expect }) => {
  api.create.mockResolvedValue(
    noteSchema.parse({
      id,
      title: 'Lecture',
      titleSource: 'user',
      archivedAt: null,
      projectIds: [1n],
      createdAt: 1n,
      updatedAt: 1n
    })
  );
  const { router, wrapper } = mount({ rpcHandlersTransport, render });
  const input = await screen.findByRole('textbox', { name: 'NoteCompose' });

  fireEvent.click(screen.getByRole('button', { name: 'NoteSourcesOpen' }));
  expect(await screen.findByText('NoteSourcesEmpty')).toBeVisible();
  fireEvent.change(input, { target: { value: 'Lecture notes' } });
  await screen.findByText('Saved note');

  const workbench = renderHook(() => useWorkbench(id), { wrapper });

  expect(workbench.result.current).toMatchObject({ visible: true, tabs: [{ kind: 'sources' }] });
  await act(async () => {
    await router.navigate({ to: '/notes', search: { project: '1' } });
  });
  expect(await screen.findByRole('button', { name: 'NoteSourcesOpen' })).toBeVisible();
  expect(screen.queryByText('NoteSourcesEmpty')).toBeNull();
});

test('lost creation receipts retain the draft and prevent duplicate creation across remount', async ({
  expect
}) => {
  api.create.mockRejectedValue(new StudyError('transient', 'Receipt lost'));
  const { router } = mount({ rpcHandlersTransport, render });

  fireEvent.change(await screen.findByRole('textbox', { name: 'NoteCompose' }), {
    target: { value: 'Keep my note' }
  });
  await screen.findByText('NoteCreationUncertain');
  await act(async () => {
    await router.navigate({ to: '/practice/study-notes', search: { project: '1' } });
  });
  await act(async () => {
    await router.navigate({ to: '/notes', search: { project: '1' } });
  });
  expect(await screen.findByRole('textbox', { name: 'NoteCompose' })).toHaveValue('Keep my note');
  expect(screen.getByRole('button', { name: 'SidebarDismissDraft' })).toBeDisabled();
  expect(api.create).toHaveBeenCalledTimes(1);
});

test('opens the starter with a writing page and without attachment actions', async ({ expect }) => {
  mount({ rpcHandlersTransport, render });

  expect(await screen.findByRole('textbox', { name: 'NoteCompose' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'NoteActions' })).toBeNull();
});
