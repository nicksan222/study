import { noteSchema, defaultWorkspacePreferences } from '@study/server/api';
import {
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import type * as RichSidebarModule from '#client/app/shell/rich-sidebar.tsx';
import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

let RichSidebarNotes: typeof RichSidebarModule.RichSidebarNotes;

test.beforeEach(async ({ moduleMocks }) => {
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => ({ t: (key: string) => key, locale: 'english', date: String })
    }))
  );
  ({ RichSidebarNotes } = await import('./rich-sidebar'));
});

let preferences = defaultWorkspacePreferences;

let thirdNote = { running: true, activity: 'generating' };

function fixture({ rpcTestTransport }: Pick<ClientTestContext, 'rpcTestTransport'>) {
  return rpcTestTransport(async (tag) => {
    if (tag === 'settings.workspacePreferences') return preferences;

    if (tag === 'notes.noteSummaries')
      return {
        items: [
          {
            id: 1n,
            generatedPageCount: 5n,
            running: false,
            activity: 'idle',
            excerpt: 'Opening 1'
          },
          {
            id: 2n,
            generatedPageCount: 0n,
            running: false,
            activity: 'idle',
            excerpt: 'Opening 2'
          },
          { id: 3n, generatedPageCount: 1n, excerpt: null, ...thirdNote }
        ]
      };

    throw new Error(tag);
  });
}

const notes = [1n, 2n, 3n].map((id) =>
  noteSchema.parse({
    id,
    title: 'Note ' + id,
    titleSource: 'user',
    archivedAt: null,
    projectIds: [],
    createdAt: 1n,
    updatedAt: 2n
  })
);

test.afterEach(() => {
  cleanup();
  preferences = defaultWorkspacePreferences;
  thirdNote = { running: true, activity: 'generating' };
});

test('points to AI settings without a spinner while work waits for them', async ({ expect }) => {
  const cache = fixture({ rpcTestTransport });
  const route = createRootRoute({
    component: () => (
      <RichSidebarNotes notes={notes} subjects={[]} project={undefined} selectedNote="1" />
    )
  });
  const router = createRouter({
    routeTree: route,
    history: createMemoryHistory({ initialEntries: ['/'] })
  });

  render(
    <cache.wrapper>
      <RouterProvider router={router} />
    </cache.wrapper>
  );
  const generating = await screen.findByTitle('SidebarGenerating');

  expect(generating.querySelector('[aria-hidden="true"]')).not.toBeNull();

  await act(async () => {
    thirdNote = { running: false, activity: 'waiting' };
    await cache.notify();
  });
  const waiting = await screen.findByTitle('SidebarAiSettings');

  expect(waiting).toHaveTextContent('SidebarAiSettings');
  expect(waiting.querySelector('[aria-hidden="true"]')).toBeNull();
});

test('shows every saved note in one list with the chosen density', async ({ expect }) => {
  const cache = fixture({ rpcTestTransport });
  const route = createRootRoute({
    component: () => (
      <RichSidebarNotes
        notes={notes.map((note) => (note.id === 2n ? { ...note, archivedAt: 3n } : note))}
        subjects={[]}
        project={undefined}
        selectedNote="1"
      />
    )
  });
  const router = createRouter({
    routeTree: route,
    history: createMemoryHistory({ initialEntries: ['/'] })
  });

  render(
    <cache.wrapper>
      <RouterProvider router={router} />
    </cache.wrapper>
  );

  await screen.findByText('SidebarGenerating');
  const rows = screen.getAllByRole('link', { name: /\bNote [123]\b/ });

  expect(rows).toHaveLength(3);
  expect(rows.map((row) => row.getAttribute('data-note-id'))).toEqual(['1', '2', '3']);

  for (const row of rows) expect(row).toHaveAttribute('data-layout', 'detailed');

  expect(rows[0]).toHaveAttribute('aria-current', 'page');
  expect(within(rows[0]!).getByTitle('SidebarGeneratedPages')).toHaveTextContent('5');
  expect(within(rows[0]!).queryByText('Opening 1')).not.toBeInTheDocument();
  expect(within(rows[1]!).queryByTitle('SidebarGeneratedPages')).not.toBeInTheDocument();
  expect(within(rows[1]!).getByText('Opening 2')).toBeVisible();
  expect(within(rows[2]!).getByText('SidebarGenerating')).toBeVisible();

  await act(async () => {
    preferences = {
      ...defaultWorkspacePreferences,
      sidebarDensity: 'compact'
    };
    await cache.notify();
  });
  await waitFor(() => {
    for (const row of rows) {
      expect(row).toHaveAttribute('data-layout', 'compact');
    }
  });
});

test('shows one draft before saved notes and reveals the next retained draft after dismissal', async ({
  expect
}) => {
  const { startDraft, startDrafts } = await import('#client/features/note-workspace/index.ts');
  const view = fixture({ rpcTestTransport });
  const olderDraft = startDraft('unassigned');
  const recentDraft = startDraft('2');

  olderDraft.set('Previous draft');
  recentDraft.set('Latest draft');
  startDrafts.set(['2', 'unassigned']);
  const route = createRootRoute({
    component: () => (
      <RichSidebarNotes notes={notes} subjects={[]} project={undefined} selectedNote={null} />
    )
  });
  const router = createRouter({
    routeTree: route,
    history: createMemoryHistory({ initialEntries: ['/'] })
  });

  try {
    render(
      <view.wrapper>
        <RouterProvider router={router} />
      </view.wrapper>
    );
    const draft = await screen.findByRole('link', { name: /Latest draft/ });
    const firstNote = screen.getByRole('link', { name: /Note 1/ });

    expect(screen.queryByRole('link', { name: /Previous draft/ })).toBeNull();
    expect(draft.closest('.study-saved-notes')?.querySelector('a')).toBe(draft);
    expect(firstNote).toBeVisible();
    expect(olderDraft.get()).toBe('Previous draft');
    await userEvent.setup().click(screen.getByRole('button', { name: 'SidebarDismissDraft' }));
    expect(await screen.findByRole('link', { name: /Previous draft/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /Latest draft/ })).toBeNull();
    expect(recentDraft.get()).toBe('');
  } finally {
    olderDraft.set('');
    recentDraft.set('');
    startDrafts.set([]);
  }
});

test('marks only the open note while an unsent draft stays listed', async ({ expect }) => {
  const { startDraft, startDrafts } = await import('#client/features/note-workspace/index.ts');
  const view = fixture({ rpcTestTransport });
  const draft = startDraft('unassigned');

  draft.set('Unsent draft');
  startDrafts.set(['unassigned']);
  const root = createRootRoute({
    component: () => (
      <RichSidebarNotes
        notes={notes}
        subjects={[]}
        project={undefined}
        selectedNote={String(notes[0]?.id)}
      />
    )
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: '/notes' }),
      createRoute({ getParentRoute: () => root, path: '/notes/$noteId' })
    ]),
    history: createMemoryHistory({ initialEntries: [`/notes/${notes[0]?.id}`] })
  });

  try {
    render(
      <view.wrapper>
        <RouterProvider router={router} />
      </view.wrapper>
    );
    const row = await screen.findByRole('link', { name: /Unsent draft/ });

    expect(row).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: /Note 1/ })).toHaveAttribute('aria-current', 'page');

    await userEvent.setup().click(row);
    await waitFor(() => expect(row).toHaveAttribute('aria-current', 'page'));
  } finally {
    draft.set('');
    startDrafts.set([]);
  }
});

function mountSelectionSidebar({
  render,
  rpcTestTransport
}: Pick<ClientTestContext, 'render' | 'rpcTestTransport'>) {
  const cache = fixture({ rpcTestTransport });

  const route = createRootRoute({
    component: () => (
      <RichSidebarNotes notes={notes} subjects={[]} project={undefined} selectedNote={null} />
    )
  });
  const router = createRouter({
    routeTree: route,
    history: createMemoryHistory({ initialEntries: ['/'] })
  });

  render(
    <cache.wrapper>
      <RouterProvider router={router} />
    </cache.wrapper>
  );

  return router;
}

test('starts selection from a row context menu without navigating', async ({ expect }) => {
  const router = mountSelectionSidebar({ render, rpcTestTransport });

  fireEvent.contextMenu(await screen.findByRole('link', { name: /\bNote 1\b/ }), {
    button: 2,
    clientX: 80,
    clientY: 80
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'SidebarSelectNotes' }));
  expect(await screen.findByRole('button', { name: /\bNote 1\b/ })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  fireEvent.click(screen.getByRole('button', { name: /\bNote 2\b/ }));
  expect(screen.getByRole('button', { name: /\bNote 2\b/ })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  const row = screen.getByRole('button', { name: /\bNote 1\b/ });

  expect(row).toHaveAttribute('data-layout', 'detailed');
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe('/');
  const toolbar = screen.getByRole('toolbar', { name: 'SidebarSelectionActions' });

  expect(toolbar.parentElement).toBe(document.body);
});

test('disables batch actions for zero selected rows and cancel returns to navigation', async ({
  expect
}) => {
  mountSelectionSidebar({ render, rpcTestTransport });
  fireEvent.contextMenu(await screen.findByRole('link', { name: /\bNote 1\b/ }), {
    button: 2,
    clientX: 80,
    clientY: 80
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'SidebarSelectNotes' }));
  fireEvent.click(await screen.findByRole('button', { name: /\bNote 1\b/ }));
  const toolbar = screen.getByRole('toolbar', { name: 'SidebarSelectionActions' });

  expect(toolbar).toHaveFocus();
  expect(within(toolbar).getByRole('button', { name: 'SidebarDeleteSelected' })).toBeDisabled();
  fireEvent.click(within(toolbar).getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('link', { name: /\bNote 1\b/ })).toBeVisible();
  expect(screen.getByRole('link', { name: /\bNote 1\b/ })).toHaveFocus();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('toolbar', { name: 'SidebarSelectionActions' })
  ).not.toBeInTheDocument();
});

test('opens deletion review for the selected notes without deleting on selection', async ({
  expect
}) => {
  mountSelectionSidebar({ render, rpcTestTransport });
  fireEvent.contextMenu(await screen.findByRole('link', { name: /\bNote 1\b/ }), {
    button: 2,
    clientX: 80,
    clientY: 80
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'SidebarSelectNotes' }));
  fireEvent.click(await screen.findByRole('button', { name: /\bNote 3\b/ }));
  fireEvent.click(
    within(screen.getByRole('toolbar')).getByRole('button', { name: 'SidebarDeleteSelected' })
  );
  const dialog = await screen.findByRole('alertdialog');

  expect(within(dialog).getByText('Note 1')).toBeVisible();
  expect(within(dialog).getByText('Note 3')).toBeVisible();
  expect(within(dialog).queryByText('Note 2')).not.toBeInTheDocument();
});

test('uses keyboard row toggles without changing the sidebar density or navigating', async ({
  expect
}) => {
  const router = mountSelectionSidebar({ render, rpcTestTransport });
  const original = await screen.findByRole('link', { name: /\bNote 1\b/ });

  expect(original).toHaveAttribute('data-layout', 'detailed');
  fireEvent.contextMenu(original, { button: 2, clientX: 80, clientY: 80 });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'SidebarSelectNotes' }));
  const row = await screen.findByRole('button', { name: /\bNote 2\b/ });

  expect(row).toHaveAttribute('data-layout', 'detailed');
  expect(row).toHaveAttribute('aria-pressed', 'false');
  row.focus();
  await userEvent.setup().keyboard(' ');
  expect(row).toHaveAttribute('aria-pressed', 'true');
  await userEvent.setup().keyboard('{Enter}');
  expect(row).toHaveAttribute('aria-pressed', 'false');
  expect(router.state.location.pathname).toBe('/');
});

test('offers merge only after selecting at least two notes', async ({ expect }) => {
  const cache = fixture({ rpcTestTransport });

  const route = createRootRoute({
    component: () => (
      <RichSidebarNotes notes={notes} subjects={[]} project={undefined} selectedNote={null} />
    )
  });
  const router = createRouter({
    routeTree: route,
    history: createMemoryHistory({ initialEntries: ['/'] })
  });

  render(
    <cache.wrapper>
      <RouterProvider router={router} />
    </cache.wrapper>
  );
  fireEvent.contextMenu(await screen.findByRole('link', { name: /\bNote 1\b/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'SidebarSelectNotes' }));
  expect(screen.getByRole('button', { name: 'NoteMerge' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /\bNote 2\b/ }));
  expect(screen.getByRole('button', { name: 'NoteMerge' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'NoteMerge' }));
  const dialog = await screen.findByRole('dialog');

  expect(within(dialog).getByText('NoteMergeHelp')).toBeInTheDocument();
  expect(within(dialog).getByText('Note 1')).toBeInTheDocument();
  expect(within(dialog).getByText('Note 2')).toBeInTheDocument();
});
