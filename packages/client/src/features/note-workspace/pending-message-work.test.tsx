import { chatMessageSchema, messageIdSchema } from '@study/server/api';
import type { ChatMessage, MessageVersion } from '@study/server/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import type * as AiReadinessModule from '#client/lib/ai-readiness.ts';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as PendingMessageWorkModule from './pending-message-work';

let PendingMessageWork: typeof PendingMessageWorkModule.PendingMessageWork;

let useAiReadiness: typeof AiReadinessModule.useAiReadiness;

let api: ReturnType<typeof createApi>;

function pending(origin: MessageVersion['origin'], instruction: string | null = null) {
  return chatMessageSchema.parse({
    id: messageIdSchema.parse(2n),
    noteId: 1n,
    role: 'user',
    threadRoot: null,
    replyTo: null,
    activeVersionId: 3n,
    recordingId: null,
    recordingMs: null,
    recordedIn: null,
    createdAt: 1n,
    versions: [
      {
        id: 3n,
        number: 2n,
        origin,
        instruction,
        status: 'pending',
        text: '',
        basedOn: 1n,
        createdAt: 1n
      }
    ],
    parts: [],
    citations: []
  });
}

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

function createApi() {
  return {
    provenance: vi.fn(),
    executions: vi.fn(),
    cancel: vi.fn(),
    rewrite: vi.fn()
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  api = createApi();

  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: vi.fn(() => 'ready') }))
  );
  ({ useAiReadiness } = await import('#client/lib/ai-readiness.ts'));
  ({ PendingMessageWork } = await import('./pending-message-work'));
});

test.beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useAiReadiness).mockReturnValue('ready');
  fixture = rpcHandlersTransport({
    'notes.replyVersion': api.provenance,
    'workflows.executions': api.executions,
    'workflows.cancelExecution': api.cancel,
    'notes.rewriteMessage': api.rewrite
  });
  api.provenance.mockResolvedValue({ state: 'available', requestId: 'exact-request' });
  api.executions.mockResolvedValue({ items: [execution], next: null });
});
test.afterEach(() => {
  cleanup();
});

function mount(
  { render }: Pick<ClientTestContext, 'render'>,
  message: ChatMessage = pending('summarize')
) {
  render(<PendingMessageWork message={message} version={message.versions[0]!} />, {
    wrapper: fixture.wrapper
  });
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
  expect(api.provenance).toHaveBeenCalledWith({ noteId: 1n, messageId: 2n, versionId: 3n });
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

test('says why a paused reply waits and how to continue it', async ({ expect }) => {
  api.executions.mockResolvedValue({
    items: [{ ...execution, status: 'suspended', configurationWaitReason: 'auth' }],
    next: null
  });
  mount({ render });
  expect(await screen.findByText('NoteWaitAuth')).toBeVisible();
  expect(screen.getByRole('button', { name: /AiReadinessOpenSettings/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'NoteCancel' })).toBeEnabled();
});

test('explains a waiting conversion, which keeps no captured context', async ({ expect }) => {
  api.provenance.mockResolvedValue({ state: 'unavailable', requestId: 'exact-request' });
  api.executions.mockResolvedValue({
    items: [{ ...execution, status: 'suspended', configurationWaitReason: 'config' }],
    next: null
  });
  mount({ render });

  expect(await screen.findByText('NoteWaitConfig')).toBeVisible();
  expect(screen.getByText('NoteWorkWaiting')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'NoteCancel' })).toBeNull();
});

test('says why work failed instead of a bare status', async ({ expect }) => {
  api.executions.mockResolvedValue({
    items: [{ ...execution, status: 'completed', outcome: 'failure', failureKind: 'rate_limited' }],
    next: null
  });
  mount({ render });

  const alert = await screen.findByRole('alert');

  expect(alert).toHaveTextContent('NoteSummarizeFailed');
  expect(alert).toHaveTextContent('AiFailureRateLimited');
  expect(screen.getByRole('button', { name: 'AiReadinessOpenSettings' })).toBeVisible();
  expect(screen.queryByText('NoteWorkAttention')).toBeNull();
});

test.for([
  { origin: 'summarize', instruction: null, title: 'NoteSummarizeFailed' },
  { origin: 'improve', instruction: null, title: 'NoteImproveFailed' },
  { origin: 'instruction', instruction: 'Use bullets', title: 'NoteInstructionFailed' }
] as const)(
  'repeats a failed $origin from its card',
  async ({ origin, instruction, title }, { expect }) => {
    api.executions.mockResolvedValue({
      items: [{ ...execution, status: 'completed', outcome: 'failure', failureKind: 'transient' }],
      next: null
    });
    api.rewrite.mockRejectedValue(new Error('Offline'));
    mount({ render }, pending(origin, instruction));

    expect(await screen.findByRole('alert')).toHaveTextContent(title);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(api.rewrite).toHaveBeenCalledExactlyOnceWith({
        messageId: 2n,
        origin,
        instruction: instruction ?? undefined
      })
    );
    expect(await screen.findByText('NoteRequestError')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
  }
);

test.for([
  { status: 'completed', outcome: 'failure', failureKind: 'cancelled' },
  { status: 'cancelled', outcome: null, failureKind: null }
])(
  'says that stopped work stopped ($status), without calling it a failure',
  async (ended, { expect }) => {
    api.executions.mockResolvedValue({
      items: [{ ...execution, ...ended, canCancel: false }],
      next: null
    });
    mount({ render });

    expect(await screen.findByText('NoteWorkStopped')).toBeVisible();
    expect(screen.queryByText('NoteThinking')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
  }
);

const stopped = { status: 'cancelled' };

const failed = (failureKind: string) => ({ status: 'completed', outcome: 'failure', failureKind });

test.for([
  {
    ended: stopped,
    readiness: 'setup',
    reason: 'AiReadinessSetup',
    way: 'AiReadinessOpenSettings'
  },
  { ended: stopped, readiness: 'unavailable', reason: 'AiReadinessUnavailable', way: 'Retry' },
  {
    ended: failed('transient'),
    readiness: 'setup',
    reason: 'AiReadinessSetup',
    way: 'AiReadinessOpenSettings'
  },
  {
    ended: failed('config'),
    readiness: 'unavailable',
    reason: 'AiReadinessUnavailable',
    way: 'Retry'
  }
] as const)(
  'says why ended work cannot be repeated ($ended.status, $readiness)',
  async ({ ended, readiness, reason, way }, { expect }) => {
    vi.mocked(useAiReadiness).mockReturnValue(readiness);
    api.executions.mockResolvedValue({
      items: [{ ...execution, ...ended, canCancel: false }],
      next: null
    });
    mount({ render });

    const notice = within((await screen.findByText(reason)).closest<HTMLElement>('.ui-notice')!);

    expect(notice.getByRole('button', { name: new RegExp(way) })).toBeEnabled();
    expect(
      screen
        .getAllByRole('button', { name: 'Retry' })
        .filter((button) => button.hasAttribute('disabled'))
    ).toHaveLength(1);
  }
);

test('lets a failure that leads to Settings explain the missing setup alone', async ({
  expect
}) => {
  vi.mocked(useAiReadiness).mockReturnValue('setup');
  api.executions.mockResolvedValue({
    items: [{ ...execution, ...failed('config'), canCancel: false }],
    next: null
  });
  mount({ render });

  expect(await screen.findByRole('alert')).toHaveTextContent('AiFailureConfig');
  expect(screen.getAllByRole('button', { name: /AiReadinessOpenSettings/ })).toHaveLength(1);
  expect(screen.queryByText('AiReadinessSetup')).toBeNull();
});

test('offers no reason where there is nothing to repeat', async ({ expect }) => {
  vi.mocked(useAiReadiness).mockReturnValue('setup');
  api.executions.mockResolvedValue({
    items: [{ ...execution, ...stopped, canCancel: false }],
    next: null
  });
  mount({ render }, pending('convert'));

  expect(await screen.findByText('NoteWorkStopped')).toBeVisible();
  expect(screen.queryByText('AiReadinessSetup')).toBeNull();
});
