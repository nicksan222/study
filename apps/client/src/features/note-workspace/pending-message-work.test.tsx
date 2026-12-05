import { noteIdSchema, messageIdSchema, versionIdSchema } from '@study/server/api';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as __MockType0 from './pending-message-work';

let PendingMessageWork: typeof __MockType0.PendingMessageWork;

let api: ReturnType<typeof createMockState>['api'];

const target = {
  noteId: noteIdSchema.parse(1n),
  messageId: messageIdSchema.parse(2n),
  versionId: versionIdSchema.parse(3n)
};

const execution = {
  id: 'exact-run',
  workflow: 'reply',
  correlationId: 'exact-request',
  status: 'running',
  outcome: null,
  failureKind: null,
  configurationWaitReason: null,
  canCancel: true,
  createdAtMs: 1n,
  updatedAtMs: 1n
};

let fixture: ReturnType<ClientTestContext['rpcHandlersTransport']>;

function createMockState() {
  return {
    api: (() => ({
      provenance: vi.fn(),
      executions: vi.fn(),
      cancel: vi.fn()
    }))()
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  const __mockState = createMockState();

  api = __mockState.api;

  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  const __mockModule0 = await import('./pending-message-work');

  PendingMessageWork = __mockModule0.PendingMessageWork;
});

test.beforeEach(() => {
  vi.resetAllMocks();
  fixture = rpcHandlersTransport({
    'notes.replyVersion': api.provenance,
    'workflows.executions': api.executions,
    'workflows.cancelExecution': api.cancel
  });
  api.provenance.mockResolvedValue({ state: 'available', requestId: 'exact-request' });
  api.executions.mockResolvedValue({ items: [execution], next: null });
});
test.afterEach(() => {
  cleanup();
});

function mount({ render }: Pick<ClientTestContext, 'render'>) {
  render(<PendingMessageWork {...target} />, { wrapper: fixture.wrapper });
}

test('cancels the exact pending version and waits for committed stopping state', async ({
  expect
}) => {
  api.cancel.mockImplementation(async () => {
    api.executions.mockResolvedValue({
      items: [{ ...execution, status: 'cancelling', canCancel: false }],
      next: null
    });

    return { ...execution, status: 'cancelling', canCancel: false };
  });
  mount({ render });
  const button = await screen.findByRole('button', { name: 'NoteCancel' });

  expect(screen.getByRole('status')).toHaveTextContent('NoteThinking');
  expect(document.querySelector('[data-slot="loading-placeholder"]')).toBeNull();

  fireEvent.click(button);
  await waitFor(() =>
    expect(api.cancel).toHaveBeenCalledExactlyOnceWith({ id: 'exact-run', mode: 'safe' })
  );
  await waitFor(() => expect(button).toBeDisabled());
  expect(api.provenance).toHaveBeenCalledWith(target);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('NoteWorkStopping'));
});

test('keeps an ambiguous cancellation disabled until an explicit status refresh', async ({
  expect
}) => {
  api.cancel.mockRejectedValue(new Error('Offline'));
  mount({ render });
  fireEvent.click(await screen.findByRole('button', { name: 'NoteCancel' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('NoteWorkStopError');
  expect(screen.getByRole('button', { name: 'NoteCancel' })).toBeDisabled();
  expect(api.cancel).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'LibraryRefresh' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'NoteCancel' })).toBeEnabled());
  expect(api.cancel).toHaveBeenCalledTimes(1);
});
