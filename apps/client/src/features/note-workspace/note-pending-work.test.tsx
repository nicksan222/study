import { noteIdSchema, executionIdSchema } from '@study/server/api';
import type { NoteWorkItem } from '@study/server/api';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as __MockType0 from './note-pending-work';

let NotePendingWork: typeof __MockType0.NotePendingWork;

let api: ReturnType<typeof createMockState>['api'];

const id = noteIdSchema.parse(1n);

const row: NoteWorkItem = {
  kind: 'reply',
  title: null,
  requestId: 'reply-request',
  execution: {
    id: executionIdSchema.parse('reply-run'),
    workflow: 'reply',
    correlationId: 'reply-request',
    status: 'running',
    outcome: null,
    failureKind: null,
    configurationWaitReason: null,
    canCancel: true,
    createdAtMs: 1n,
    updatedAtMs: 1n
  }
};

function mount({
  rpcHandlersTransport,
  render
}: Pick<ClientTestContext, 'rpcHandlersTransport' | 'render'>) {
  const fixture = rpcHandlersTransport({
    'notes.noteWork': api.work,
    'workflows.cancelExecution': api.cancel,
    'pages.cancelTransform': api.transform
  });

  render(<NotePendingWork id={id} />, { wrapper: fixture.wrapper });

  return fixture;
}

function createMockState() {
  return {
    api: (() => ({
      work: vi.fn(),
      cancel: vi.fn(),
      transform: vi.fn()
    }))()
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  const __mockState = createMockState();

  api = __mockState.api;

  moduleMocks.use(
    vi.doMock('@tanstack/react-router', () => ({
      Link: ({ children, to, ...props }: React.ComponentProps<'a'> & { to: string }) => (
        <a href={to} {...props}>
          {children}
        </a>
      )
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => ({
        t: (key: string, values?: { title: string }) => (values ? key + ' ' + values.title : key)
      })
    }))
  );
  const __mockModule0 = await import('./note-pending-work');

  NotePendingWork = __mockModule0.NotePendingWork;
});

test.beforeEach(() => vi.resetAllMocks());
test.afterEach(() => {
  cleanup();
});

test('stops the exact execution safely and waits for committed cancellation', async ({
  expect
}) => {
  let stopping = false;

  api.work.mockImplementation(async () => ({
    items: stopping
      ? [{ ...row, execution: { ...row.execution, status: 'cancelling', canCancel: false } }]
      : [row],
    next: null
  }));
  let resolve!: (value: unknown) => void;

  api.cancel.mockImplementation(
    () =>
      new Promise((accept) => {
        resolve = accept;
      })
  );
  mount({ rpcHandlersTransport, render });
  const stop = await screen.findByRole('button', { name: 'NoteWorkStop NoteWorkReply' });

  expect(api.work).toHaveBeenCalledWith({ noteId: id, limit: 20, before: undefined });
  fireEvent.click(stop);
  await waitFor(() => expect(stop).toBeDisabled());
  await waitFor(() =>
    expect(api.cancel).toHaveBeenCalledExactlyOnceWith({ id: row.execution.id, mode: 'safe' })
  );
  stopping = true;
  await act(async () => resolve({ ...row.execution, status: 'cancelling', canCancel: false }));
  expect(await screen.findByRole('status', { name: 'NoteWorkStopping' })).toBeInTheDocument();
  expect(stop).toBeDisabled();
});

test('shows the operation and waiting state while keeping live details collapsed', async ({
  expect
}) => {
  api.work.mockResolvedValue({
    items: [
      {
        ...row,
        kind: 'transform',
        title: 'A long study guide title',
        execution: { ...row.execution, status: 'suspended' }
      }
    ],
    next: null
  });
  mount({ rpcHandlersTransport, render });
  const status = await screen.findByRole('status', { name: 'NoteWorkWaiting' });

  expect(status).toHaveTextContent('NoteWorkWaiting');
  expect(status).toHaveAttribute('data-state', 'waiting');
  expect(screen.getByText('NoteWorkTransform')).toBeVisible();
  expect(screen.getByText('A long study guide title')).toBeVisible();
  const summary = screen.getByText('NoteWorkDetails');
  const details = summary.closest('details');

  expect(details).not.toHaveAttribute('open');
  fireEvent.click(summary);
  expect(details).toHaveAttribute('open');
});

test('uses domain cancellation for transforms and reconciles a lost response without replay', async ({
  expect
}) => {
  const transform = { ...row, kind: 'transform', title: 'Study guide' };
  let cancelled = false;

  api.work.mockImplementation(async () => ({ items: cancelled ? [] : [transform], next: null }));
  api.transform.mockImplementation(async () => {
    cancelled = true;

    throw new Error('Receipt lost');
  });
  mount({ rpcHandlersTransport, render });
  fireEvent.click(await screen.findByRole('button', { name: 'NoteWorkStop Study guide' }));
  await waitFor(() =>
    expect(screen.queryByRole('region', { name: 'NoteWorkHeading' })).not.toBeInTheDocument()
  );
  expect(api.transform).toHaveBeenCalledExactlyOnceWith({ requestId: row.requestId });
  expect(api.cancel).not.toHaveBeenCalled();
});

test('retains honest cancellation error and disables replay until refreshed', async ({
  expect
}) => {
  api.work.mockResolvedValue({ items: [row], next: null });
  api.cancel.mockRejectedValue(new Error('Offline'));
  mount({ rpcHandlersTransport, render });
  fireEvent.click(await screen.findByRole('button', { name: 'NoteWorkStop NoteWorkReply' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('NoteWorkStopError');
  expect(screen.getByRole('button', { name: 'NoteWorkStop NoteWorkReply' })).toBeDisabled();
  expect(api.cancel).toHaveBeenCalledTimes(1);
});

test('shows actionable guidance for configuration waits', async ({ expect }) => {
  api.work.mockResolvedValue({
    items: [
      {
        ...row,
        kind: 'transform',
        execution: {
          ...row.execution,
          status: 'suspended',
          configurationWaitReason: 'model_unavailable'
        }
      }
    ],
    next: null
  });
  mount({ rpcHandlersTransport, render });
  expect(await screen.findByText('NoteWaitModel')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Settings' })).toBeEnabled();
});
