import {
  StudyError,
  noteIdSchema,
  noteSchema,
  defaultWorkspacePreferences
} from '@study/contracts';
import { test } from '@study/testing';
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

import type * as __MockType0 from '#client/app/shell/sidebar-note-drafts.tsx';

import type { starterTransfer as starterTransferCell } from './body-autosave.queries';
import type * as __MockType1 from './start';
import type * as __MockType2 from './start-drafts.queries';

let SidebarNoteDrafts: typeof __MockType0.SidebarNoteDrafts;

let NoteStart: typeof __MockType1.NoteStart;

let startDraftKey: typeof __MockType2.startDraftKey;

let startDraft: typeof __MockType2.startDraft;

let startDrafts: typeof __MockType2.startDrafts;

let dismissStartDraft: typeof __MockType2.dismissStartDraft;

let starterTransfer: typeof starterTransferCell;

let api: ReturnType<typeof createMockState>['api'];

const id = noteIdSchema.parse(10n);

function mount({
  rpcHandlersTransport,
  render
}: Pick<test.unit.Context, 'rpcHandlersTransport' | 'render'>) {
  const fixture = rpcHandlersTransport({
    'notes.createUntitledNote': ({ project, initialMessage }) =>
      api.create(project, initialMessage),
    'notes.list': async () => ({ items: [], next: null }),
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
    path: '/pages',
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

  return { router, ...view };
}

function createMockState(mock: test.Mock) {
  return {
    api: (() => ({ create: mock.fn() }))()
  };
}

test.unit.beforeEach(async ({ mock }) => {
  const __mockState = createMockState(mock);

  api = __mockState.api;

  mock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
  mock('#client/features/note-workspace/note-editor', () => ({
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
  }));
  const __mockModule0 = await import('#client/app/shell/sidebar-note-drafts.tsx');

  SidebarNoteDrafts = __mockModule0.SidebarNoteDrafts;
  const __mockModule1 = await import('./start');

  NoteStart = __mockModule1.NoteStart;
  const __mockModule2 = await import('./start-drafts.queries');

  startDraftKey = __mockModule2.startDraftKey;
  startDraft = __mockModule2.startDraft;
  startDrafts = __mockModule2.startDrafts;
  dismissStartDraft = __mockModule2.dismissStartDraft;
  ({ starterTransfer } = await import('./body-autosave.queries'));
});

// Starter drafts live for the whole client session, so every case begins by discarding them.
test.unit.beforeEach(({ vi }) => {
  vi.resetAllMocks();

  for (const scope of startDrafts.get()) dismissStartDraft(scope);
});
test.unit.afterEach(({ cleanup }) => {
  cleanup();
});

test.unit.stable(
  'switching subjects before the idle save preserves independent drafts',
  async ({ screen, fireEvent, act, expect, waitFor, rpcHandlersTransport, render }) => {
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
    expect(startDrafts.get()).toEqual(['2', '1']);
    expect(api.create).not.toHaveBeenCalled();
    expect(startDraft(startDraftKey('1')).get()).toBe('Math draft');
    expect(startDraft(startDraftKey('2')).get()).toBe('History draft');
  }
);

test.unit.stable(
  'idle autosave creates once and hands later typing to the saved notebook',
  async ({ screen, fireEvent, waitFor, expect, act, rpcHandlersTransport, render }) => {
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
    expect(startDraft(startDraftKey('1')).get()).toBe('');
    expect(startDrafts.get()).toEqual([]);
    expect(starterTransfer(id).get()).toMatchObject({
      submitted: 'Lecture notes',
      text: 'Newer notes'
    });
  }
);

test.unit.stable(
  'lost creation receipts retain the draft and prevent duplicate creation across remount',
  async ({ fireEvent, screen, expect, act, rpcHandlersTransport, render }) => {
    api.create.mockRejectedValue(new StudyError('transient', 'Receipt lost'));
    const { router } = mount({ rpcHandlersTransport, render });

    fireEvent.change(await screen.findByRole('textbox', { name: 'NoteCompose' }), {
      target: { value: 'Keep my note' }
    });
    await screen.findByText('NoteCreationUncertain');
    await act(async () => {
      await router.navigate({ to: '/pages', search: { project: '1' } });
    });
    await act(async () => {
      await router.navigate({ to: '/notes', search: { project: '1' } });
    });
    expect(await screen.findByRole('textbox', { name: 'NoteCompose' })).toHaveValue('Keep my note');
    expect(screen.getByRole('button', { name: 'SidebarDismissDraft' })).toBeDisabled();
    expect(api.create).toHaveBeenCalledTimes(1);
  }
);

test.unit.stable(
  'opens the starter with a writing page and without attachment actions',
  async ({ expect, screen, rpcHandlersTransport, render }) => {
    mount({ rpcHandlersTransport, render });

    expect(await screen.findByRole('textbox', { name: 'NoteCompose' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'NoteActions' })).toBeNull();
  }
);
