import { chatMessageSchema } from '@study/server/api';
import type * as Router from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vite-plus/test';

import type * as AiReadinessModule from '#client/lib/ai-readiness.ts';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as FailedConversionModule from './failed-conversion';

let useAiReadiness: typeof AiReadinessModule.useAiReadiness;

let FailedMessageConversion: typeof FailedConversionModule.FailedMessageConversion;

let api: ReturnType<typeof createApi>;

const message = chatMessageSchema.parse({
  id: 2n,
  noteId: 1n,
  role: 'user',
  threadRoot: null,
  replyTo: null,
  activeVersionId: 3n,
  recordingId: null,
  recordingMs: null,
  recordedIn: null,
  createdAt: 1n,
  parts: [],
  citations: [],
  versions: [
    {
      id: 3n,
      number: 1n,
      origin: 'typed',
      status: 'complete',
      text: 'Original',
      basedOn: null,
      instruction: null,
      createdAt: 1n
    },
    {
      id: 4n,
      number: 2n,
      origin: 'convert',
      status: 'failed',
      text: '',
      basedOn: 3n,
      instruction: null,
      createdAt: 2n,
      generationRequestId: 'saved-conversion'
    }
  ]
});

let fixture: ReturnType<ClientTestContext['rpcHandlersTransport']>;

function Provider({ children }: { children: ReactNode }) {
  return <fixture.wrapper>{children}</fixture.wrapper>;
}

function createApi() {
  return {
    snapshot: vi.fn(),
    convert: vi.fn(),
    discard: vi.fn(),
    executions: vi.fn()
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  api = createApi();

  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: vi.fn(() => 'ready') }))
  );
  moduleMocks.use(
    vi.doMock('@tanstack/react-router', async (load) => ({
      ...(await load<typeof Router>()),
      Link: ({ to, children }: { to: string; children?: ReactNode }) => <a href={to}>{children}</a>
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  ({ useAiReadiness } = await import('#client/lib/ai-readiness.ts'));
  ({ FailedMessageConversion } = await import('./failed-conversion'));
});

test.beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useAiReadiness).mockReturnValue('ready');
  fixture = rpcHandlersTransport({
    'notes.replySnapshot': api.snapshot,
    'notes.convertMessage': api.convert,
    'notes.deleteMessageVersion': api.discard,
    'workflows.executions': api.executions
  });
  api.snapshot.mockResolvedValue({
    requestId: 'saved-conversion',
    noteId: 1n,
    messageId: 2n,
    versionId: 4n,
    contextRevision: 1n,
    messages: [{ messageId: 2n, versionId: 3n, role: 'user', text: 'Original', attachments: [] }],
    generation: {
      origin: 'convert',
      instruction: null,
      conversion: { strategyId: 'saved-strategy', baseVersionId: 3n }
    }
  });
  api.executions.mockResolvedValue({ items: [], next: null });
  api.convert.mockResolvedValue({
    requestId: 'new-conversion',
    noteId: 1n,
    messageId: 2n,
    versionId: 5n
  });
  api.discard.mockResolvedValue(message);
});
test.afterEach(() => {
  cleanup();
});

test.for(['retry', 'discard'] as const)(
  'exposes %s for a failed conversion without changing its original input',
  async (action, { expect }) => {
    render(
      <Provider>
        <FailedMessageConversion message={message} version={message.versions[1]} />
      </Provider>
    );
    expect(screen.getByText('NoteConversionFailed')).toBeVisible();
    const retry = screen.getByRole('button', { name: 'Retry' });

    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(
      action === 'retry' ? retry : screen.getByRole('button', { name: 'NoteDiscardConversion' })
    );
    await waitFor(() => {
      if (action === 'retry')
        expect(api.convert).toHaveBeenCalledWith({
          messageId: 2n,
          expectedActiveVersionId: 3n,
          strategyId: 'saved-strategy'
        });
      else expect(api.discard).toHaveBeenCalledWith({ messageId: 2n, versionId: 4n });
    });
  }
);

test('keeps recovery retries blocked while another version has active work', async ({ expect }) => {
  const busy = chatMessageSchema.parse({
    ...message,
    versions: [
      ...message.versions,
      {
        id: 5n,
        number: 3n,
        origin: 'improve',
        status: 'pending',
        text: '',
        basedOn: 3n,
        instruction: null,
        createdAt: 3n
      }
    ]
  });

  render(
    <Provider>
      <FailedMessageConversion message={busy} version={busy.versions[1]} />
    </Provider>
  );
  await waitFor(() => expect(api.snapshot).toHaveBeenCalled());
  expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'NoteDiscardConversion' })).toBeEnabled();
});

test('blocks AI conversion recovery without setup while preserving discard', async ({ expect }) => {
  vi.mocked(useAiReadiness).mockReturnValue('setup');
  render(
    <Provider>
      <FailedMessageConversion message={message} version={message.versions[1]} />
    </Provider>
  );
  await waitFor(() => expect(api.snapshot).toHaveBeenCalled());
  expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled();
  expect(screen.getByText('AiReadinessSetup')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(api.convert).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'NoteDiscardConversion' }));
  await waitFor(() => expect(api.discard).toHaveBeenCalledWith({ messageId: 2n, versionId: 4n }));
});

test.for([
  { readiness: 'setup', unreadable: 0 },
  { readiness: 'unavailable', unreadable: 1 }
] as const)(
  'says why a conversion failed and leads to Settings while readiness is $readiness',
  async ({ readiness, unreadable }, { expect }) => {
    vi.mocked(useAiReadiness).mockReturnValue(readiness);
    api.executions.mockResolvedValue({
      items: [
        {
          id: 'execution',
          workflow: 'reply',
          correlationId: 'saved-conversion',
          status: 'completed',
          outcome: 'failure',
          failureKind: 'config',
          configurationWaitReason: null,
          canCancel: false,
          createdAtMs: 1n,
          updatedAtMs: 1n
        }
      ],
      next: null
    });
    render(
      <Provider>
        <FailedMessageConversion message={message} version={message.versions[1]} />
      </Provider>
    );
    expect(await screen.findByText(/AiFailureConfig.*NoteConversionFailedHelp/)).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'AiReadinessOpenSettings' })).toHaveLength(1);
    expect(screen.queryAllByText('AiReadinessUnavailable')).toHaveLength(unreadable);
  }
);

test('offers retry and discard from the failed conversion context menu', async ({ expect }) => {
  render(
    <Provider>
      <FailedMessageConversion message={message} version={message.versions[1]} />
    </Provider>
  );
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled());
  fireEvent.contextMenu(screen.getByText('NoteConversionFailed'), {
    button: 2,
    clientX: 40,
    clientY: 40
  });
  expect(await screen.findByRole('menuitem', { name: 'Retry' })).toBeVisible();
  fireEvent.click(screen.getByRole('menuitem', { name: 'NoteDiscardConversion' }));
  await waitFor(() => expect(api.discard).toHaveBeenCalledWith({ messageId: 2n, versionId: 4n }));
});
