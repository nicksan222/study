import {
  noteIdSchema,
  pageIdSchema,
  chatMessageSchema,
  defaultWorkspacePreferences
} from '@study/server/api';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as __MockType0 from './workbench.queries';

let useWorkbench: typeof __MockType0.useWorkbench;

let workbenchIdentity: typeof __MockType0.workbenchIdentity;

let preferences: { expandPages: boolean };

const threadApi = () => ({ thread: vi.fn() });

let api: ReturnType<typeof threadApi>;

const id = noteIdSchema.parse(1n);

const otherId = noteIdSchema.parse(2n);

function mount({
  rpcTestTransport,
  renderHook
}: Pick<ClientTestContext, 'rpcTestTransport' | 'renderHook'>) {
  const fixture = rpcTestTransport(async () => api.thread());
  const wrapper = fixture.wrapper;

  return {
    notify: fixture.notify,
    ...renderHook(({ noteId }) => useWorkbench(noteId), {
      wrapper,
      initialProps: { noteId: id }
    })
  };
}

function persistedPage(captureKey: string) {
  return chatMessageSchema.parse({
    id: 3n,
    noteId: id,
    captureKey,
    role: 'user',
    threadRoot: null,
    replyTo: null,
    activeVersionId: 4n,
    recordingId: null,
    recordingMs: null,
    recordedIn: null,
    createdAt: 1n,
    versions: [
      {
        id: 4n,
        number: 1n,
        origin: 'typed',
        status: 'complete',
        text: '# Saved page',
        basedOn: null,
        instruction: null,
        createdAt: 1n
      }
    ],
    parts: [],
    citations: []
  });
}

test.beforeEach(async ({ moduleMocks }) => {
  preferences = { expandPages: false };
  api = threadApi();

  moduleMocks.use(
    vi.doMock('#client/lib/workspace-preferences.queries.ts', () => ({
      useWorkspacePreferences: () => ({ ...defaultWorkspacePreferences, ...preferences })
    }))
  );
  const __mockModule0 = await import('./workbench.queries');

  useWorkbench = __mockModule0.useWorkbench;
  workbenchIdentity = __mockModule0.workbenchIdentity;
});

test.beforeEach(() => {
  vi.resetAllMocks();
  api.thread.mockResolvedValue({ items: [], next: null });
});

test.afterEach(() => {
  cleanup();
});

test('opens a persisted material once and refreshes a page message without converting a quick note', async ({
  expect
}) => {
  const view = mount({ rpcTestTransport, renderHook });
  const target = {
    kind: 'page' as const,
    pageId: pageIdSchema.parse(8n),
    title: 'Document'
  };

  await waitFor(() => expect(api.thread).toHaveBeenCalled());
  act(() => view.result.current.open(target));
  await waitFor(() => expect(view.result.current.tabs).toEqual([target]));
  act(() => view.result.current.hide());
  await waitFor(() => expect(view.result.current.visible).toBe(false));
  act(() => view.result.current.open(target));
  await waitFor(() => expect(view.result.current.visible).toBe(true));
  expect(view.result.current.tabs).toHaveLength(1);
  const message = persistedPage('page-message');

  act(() => view.result.current.open({ kind: 'message', message }));
  api.thread.mockResolvedValue({ items: [{ ...message, description: 'Updated' }], next: null });
  await act(async () => {
    await view.notify();
  });
  await waitFor(() =>
    expect(view.result.current.tabs[1]).toMatchObject({
      kind: 'message',
      message: { description: 'Updated' }
    })
  );
  expect(view.result.current.tabs[0]).toEqual(target);
});

test('keeps tabs while hidden and selects the adjacent document when the active tab closes', async ({
  expect
}) => {
  const view = mount({ rpcTestTransport, renderHook });
  const identities: string[] = [];

  for (const title of ['First', 'Second', 'Third']) {
    act(() =>
      view.result.current.open({
        kind: 'page',
        pageId: pageIdSchema.parse(BigInt(identities.length + 1)),
        title
      })
    );
    await waitFor(() => expect(view.result.current.tabs).toHaveLength(identities.length + 1));
    identities.push(view.result.current.active!);
  }

  act(() => view.result.current.select(identities[1]!));
  await waitFor(() => expect(view.result.current.active).toBe(identities[1]));
  act(() => view.result.current.hide());
  await waitFor(() => expect(view.result.current.visible).toBe(false));
  expect(view.result.current.tabs.map(workbenchIdentity)).toEqual(identities);
  act(() => view.result.current.select(identities[1]!));
  await waitFor(() => expect(view.result.current.visible).toBe(true));
  act(() => view.result.current.close(identities[1]!));
  await waitFor(() => expect(view.result.current.active).toBe(identities[2]));
  act(() => view.result.current.close(identities[0]!));
  await waitFor(() => expect(view.result.current.tabs).toHaveLength(1));
  expect(view.result.current.active).toBe(identities[2]);
  act(() => view.result.current.close(identities[2]!));
  await waitFor(() => expect(view.result.current.tabs).toHaveLength(0));
  expect(view.result.current.visible).toBe(false);
  expect(view.result.current.active).toBeUndefined();
});

test('isolates page tabs by note and restores them when returning to the note', async ({
  expect
}) => {
  const view = mount({ rpcTestTransport, renderHook });

  act(() =>
    view.result.current.open({
      kind: 'page',
      pageId: pageIdSchema.parse(1n),
      title: 'First note page'
    })
  );
  await waitFor(() => expect(view.result.current.tabs).toHaveLength(1));
  const firstIdentity = view.result.current.active;

  view.rerender({ noteId: otherId });
  expect(view.result.current.tabs).toHaveLength(0);
  expect(view.result.current.visible).toBe(false);
  act(() =>
    view.result.current.open({
      kind: 'page',
      pageId: pageIdSchema.parse(2n),
      title: 'Second note page'
    })
  );
  await waitFor(() => expect(view.result.current.tabs).toHaveLength(1));
  expect(view.result.current.active).not.toBe(firstIdentity);
  view.rerender({ noteId: id });
  expect(view.result.current.active).toBe(firstIdentity);
  expect(view.result.current.tabs).toHaveLength(1);
  expect(view.result.current.visible).toBe(true);
});

test('uses the configured initial width until the user manually changes it', async ({ expect }) => {
  preferences.expandPages = true;
  const view = mount({ rpcTestTransport, renderHook });

  expect(view.result.current.expanded).toBe(true);
  act(() => view.result.current.expand());
  await waitFor(() => expect(view.result.current.expanded).toBe(false));
  preferences.expandPages = false;
  view.rerender({ noteId: id });
  preferences.expandPages = true;
  view.rerender({ noteId: id });
  expect(view.result.current.expanded).toBe(false);
  preferences.expandPages = false;
});

test('opens the action card on request and docks existing tabs without creating pages', async ({
  expect
}) => {
  const view = mount({ rpcTestTransport, renderHook });

  expect(view.result.current.cardVisible).toBe(false);
  act(() => view.result.current.toggleCard());
  await waitFor(() => expect(view.result.current.cardVisible).toBe(true));
  act(() => view.result.current.showEditor('bottom'));
  await waitFor(() => expect(view.result.current.visible).toBe(false));
  await waitFor(() => expect(view.result.current.tabs).toHaveLength(0));
  act(() => view.result.current.toggleCard());
  await waitFor(() => expect(view.result.current.cardVisible).toBe(false));
  const target = {
    kind: 'page' as const,
    pageId: pageIdSchema.parse(88n),
    title: 'Existing document'
  };

  act(() => view.result.current.open(target));
  await waitFor(() => expect(view.result.current.cardVisible).toBe(false));
  act(() => view.result.current.hide());
  await waitFor(() => expect(view.result.current.cardVisible).toBe(false));
  act(() => view.result.current.toggleCard());
  await waitFor(() => expect(view.result.current.cardVisible).toBe(true));
  act(() => view.result.current.showEditor('bottom'));
  await waitFor(() => expect(view.result.current.dock).toBe('bottom'));
  await waitFor(() => expect(view.result.current.visible).toBe(true));
  await waitFor(() => expect(view.result.current.cardVisible).toBe(false));
  await waitFor(() => expect(view.result.current.tabs).toEqual([target]));
  act(() => view.result.current.showEditor('side'));
  await waitFor(() => expect(view.result.current.dock).toBe('side'));
  await waitFor(() => expect(view.result.current.tabs).toEqual([target]));
  act(() => view.result.current.close(workbenchIdentity(target)));
  await waitFor(() => expect(view.result.current.cardVisible).toBe(true));
});

test('switches from an open editor back to its action card without dropping tabs', async ({
  expect
}) => {
  const view = mount({ rpcTestTransport, renderHook });

  act(() => view.result.current.open({ kind: 'new', captureKey: 'draft-card', text: '' }));
  await waitFor(() => expect(view.result.current.cardVisible).toBe(false));
  act(() => view.result.current.toggleCard());
  await waitFor(() => expect(view.result.current.visible).toBe(false));
  await waitFor(() => expect(view.result.current.cardVisible).toBe(true));
  await waitFor(() => expect(view.result.current.tabs).toHaveLength(1));
});

test('the note assistant is one document-style tab, survives hiding and stays scoped across note switches', async ({
  expect
}) => {
  const view = mount({ rpcTestTransport, renderHook });

  act(() => view.result.current.open({ kind: 'assistant' }));
  act(() => view.result.current.open({ kind: 'assistant' }));
  await waitFor(() => expect(view.result.current.tabs).toEqual([{ kind: 'assistant' }]));
  expect(view.result.current.active).toBe('assistant');
  act(() => view.result.current.hide());
  act(() => view.result.current.showEditor('side'));
  await waitFor(() => expect(view.result.current.visible).toBe(true));
  view.rerender({ noteId: otherId });
  await waitFor(() => expect(view.result.current.tabs).toEqual([]));
  view.rerender({ noteId: id });
  await waitFor(() => expect(view.result.current.tabs).toEqual([{ kind: 'assistant' }]));
  act(() => view.result.current.close('assistant'));
  await waitFor(() => expect(view.result.current.tabs).toEqual([]));
});

test('starts phone notes with reading visible and opens the context card on request', async ({
  expect
}) => {
  const media = window.matchMedia('(max-width: 600px)');

  vi.spyOn(window, 'matchMedia').mockReturnValue({ ...media, matches: true });
  const view = mount({ rpcTestTransport, renderHook });

  await waitFor(() => expect(view.result.current.cardVisible).toBe(false));
  act(() => view.result.current.toggleCard());
  await waitFor(() => expect(view.result.current.cardVisible).toBe(true));
  act(() => view.result.current.toggleCard());
  await waitFor(() => expect(view.result.current.cardVisible).toBe(false));
});
