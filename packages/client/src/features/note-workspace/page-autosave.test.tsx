import {
  StudyError,
  noteIdSchema,
  chatMessageSchema,
  defaultWorkspacePreferences
} from '@study/server/api';
import { act, cleanup, renderHook } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as PageAutosaveQueriesModule from './page-autosave.queries';
import type { PageTarget } from './page-identity';

let usePageAutosave: typeof PageAutosaveQueriesModule.usePageAutosave;

let preferences: ReturnType<typeof createMockState>['preferences'];

let api: ReturnType<typeof createMockState>['api'];

const id = noteIdSchema.parse(1n);

const target: PageTarget = { kind: 'new', captureKey: 'page-test-capture' };

function message(text: string, versionId = 10n, basedOn: bigint | null = null) {
  return chatMessageSchema.parse({
    id: 2n,
    noteId: id,
    captureKey: 'page-test-capture',
    role: 'user',
    threadRoot: null,
    replyTo: null,
    activeVersionId: versionId,
    recordingId: null,
    recordingMs: null,
    recordedIn: null,
    createdAt: 1n,
    versions: [
      {
        id: versionId,
        number: basedOn ? 2n : 1n,
        origin: basedOn ? 'edited' : 'typed',
        status: 'complete',
        text,
        basedOn,
        instruction: null,
        createdAt: 1n
      }
    ],
    parts: [],
    citations: []
  });
}

function mount(
  { rpcTestTransport, renderHook }: Pick<ClientTestContext, 'rpcTestTransport' | 'renderHook'>,
  page: PageTarget = target
) {
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag === 'notes.postMessage') return api.post(input);

    if (tag === 'notes.editMessage') return api.edit(input);

    if (tag === 'notes.message') return api.message(input);

    throw new Error(`Unexpected ${tag}`);
  });

  return renderHook(() => usePageAutosave(id, page), { wrapper: fixture.wrapper });
}

function createMockState() {
  return {
    preferences: { autosaveIntervalSeconds: 3 },
    api: { post: vi.fn(), edit: vi.fn(), message: vi.fn() }
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  ({ preferences, api } = createMockState());

  moduleMocks.use(
    vi.doMock('#client/lib/workspace-preferences.queries.ts', () => ({
      useWorkspacePreferences: () => ({ ...defaultWorkspacePreferences, ...preferences })
    }))
  );
  ({ usePageAutosave } = await import('./page-autosave.queries'));
});

test.beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
});
test.afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('autosaves every three seconds, serializes writes and preserves typing during a pending save', async ({
  expect
}) => {
  let accept!: (value: ReturnType<typeof message>) => void;

  api.post.mockReturnValue(
    new Promise((resolve) => {
      accept = resolve;
    })
  );
  api.edit.mockResolvedValue(message('Later typing', 11n, 10n));
  const view = mount({ rpcTestTransport, renderHook });

  act(() => view.result.current.setText('# First page'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(api.post).toHaveBeenCalledExactlyOnceWith({
    noteId: id,
    captureKey: 'page-test-capture',
    text: '# First page',
    format: 'document',
    requestReply: false
  });
  act(() => view.result.current.setText('Later typing'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(6000);
  });
  expect(api.post).toHaveBeenCalledTimes(1);
  await act(async () => {
    accept(message('# First page'));
  });
  expect(view.result.current.draft.text).toBe('Later typing');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(api.edit).toHaveBeenCalledExactlyOnceWith({
    messageId: 2n,
    text: 'Later typing',
    expectedActiveVersionId: 10n
  });
});

test('retains an uncertain creation across remounts and retries its exact capture identity only on request', async ({
  expect
}) => {
  api.post
    .mockRejectedValueOnce(new StudyError('transient', 'offline'))
    .mockResolvedValueOnce(message('Original'));
  const first = mount({ rpcTestTransport, renderHook });

  act(() => first.result.current.setText('Original'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  first.unmount();
  const next = mount({ rpcTestTransport, renderHook }, target);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(9000);
  });
  expect(api.post).toHaveBeenCalledTimes(1);
  await act(async () => {
    await next.result.current.save();
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(api.post.mock.calls[1]).toEqual(api.post.mock.calls[0]);
  expect(next.result.current.draft.error).toBeUndefined();
});

test('keeps local changes when another writer advances the active version', async ({ expect }) => {
  api.edit.mockRejectedValue(new StudyError('invalid_input', 'conflict'));
  api.message.mockResolvedValue(message('Other writer', 11n, 10n));
  const view = mount(
    { rpcTestTransport, renderHook },
    { kind: 'message', message: message('Original') }
  );

  act(() => view.result.current.setText('My changes'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(view.result.current.draft.text).toBe('My changes');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(view.result.current.draft.conflict?.activeVersionId).toBe(11n);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(9000);
  });
  expect(api.edit).toHaveBeenCalledTimes(1);
});

test('flushes edits typed during a save when their document tab closes', async ({ expect }) => {
  let accept!: (value: ReturnType<typeof message>) => void;

  api.post.mockReturnValue(
    new Promise((resolve) => {
      accept = resolve;
    })
  );
  api.edit.mockResolvedValue(message('Final text', 11n, 10n));
  const view = mount({ rpcTestTransport, renderHook });

  act(() => view.result.current.setText('First text'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  act(() => view.result.current.setText('Final text'));
  view.unmount();
  await act(async () => {
    accept(message('First text'));
  });
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(api.edit).toHaveBeenCalledExactlyOnceWith({
    messageId: 2n,
    text: 'Final text',
    expectedActiveVersionId: 10n
  });
});

test('reconciles a lost edit receipt without creating a duplicate version', async ({ expect }) => {
  api.edit.mockRejectedValue(new StudyError('transient', 'Lost receipt'));
  api.message.mockResolvedValue(message('Updated text', 11n, 10n));
  const view = mount(
    { rpcTestTransport, renderHook },
    { kind: 'message', message: message('Original') }
  );

  act(() => view.result.current.setText('Updated text'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3001);
  });
  expect(view.result.current.draft.error).toBeUndefined();
  expect(view.result.current.draft.savedText).toBe('Updated text');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(9000);
  });
  expect(api.edit).toHaveBeenCalledTimes(1);
});

test('waits for the configured autosave interval before creating a page', async ({ expect }) => {
  preferences.autosaveIntervalSeconds = 8;
  api.post.mockResolvedValue(message('Longer pause'));
  const view = mount({ rpcTestTransport, renderHook });

  act(() => view.result.current.setText('Longer pause'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(7999);
  });
  expect(api.post).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(api.post).toHaveBeenCalledTimes(1);
  preferences.autosaveIntervalSeconds = 3;
});

test('accepts a newer edit when a deletion reuses the saved display number', ({ expect }) => {
  const saved = message('Saved', 11n, 10n);
  const updated = message('Other window', 12n, 11n);

  updated.versions.unshift({ ...saved.versions[0]!, number: 1n });
  const fixture = rpcTestTransport(async () => {
    throw new Error('Refreshing a clean draft must not write');
  });
  const view = renderHook((current) => usePageAutosave(id, { kind: 'message', message: current }), {
    wrapper: fixture.wrapper,
    initialProps: saved
  });

  view.rerender(updated);
  expect(view.result.current.draft.text).toBe('Other window');
  expect(view.result.current.draft.versionId).toBe(12n);

  view.rerender(saved);
  expect(view.result.current.draft.text).toBe('Other window');
});
