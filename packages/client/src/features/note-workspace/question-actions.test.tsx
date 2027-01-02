import { StudyError, chatMessageSchema, versionIdSchema } from '@study/server/api';
import { ChatMessageActionToolbar } from '@study/ui';
import type * as Router from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vite-plus/test';

import type * as AiReadinessModule from '#client/lib/ai-readiness.ts';
import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

import type * as QuestionActionsModule from './question-actions';

let openAiSettings: ReturnType<typeof vi.fn<() => void>>;

let useAiReadiness: typeof AiReadinessModule.useAiReadiness;

let QuestionActions: typeof QuestionActionsModule.QuestionActions;

let answer: ReturnType<typeof createMockState>['answer'];

let mark: ReturnType<typeof createMockState>['mark'];

let executions: ReturnType<typeof createMockState>['executions'];

let restore: ReturnType<typeof createMockState>['restore'];

function createMockState() {
  return {
    answer: vi.fn(),
    mark: vi.fn(),
    executions: vi.fn(),
    restore: vi.fn()
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  ({ answer, mark, executions, restore } = createMockState());
  openAiSettings = vi.fn();

  moduleMocks.use(vi.doMock('#client/lib/ai-settings-dialog.ts', () => ({ openAiSettings })));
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
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => ({ t: (key: string) => key, locale: 'english' })
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/features/note-workspace/pending-message-work', () => ({
      PendingMessageWork: () => <div role="status">NoteThinking</div>
    }))
  );
  ({ useAiReadiness } = await import('#client/lib/ai-readiness.ts'));
  ({ QuestionActions } = await import('./question-actions'));
});

test.beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useAiReadiness).mockReturnValue('ready');
  executions.mockResolvedValue({ items: [] });
});
test.afterEach(() => {
  vi.useRealTimers();
});

function note(
  kind: 'question' | 'note' = 'question',
  answerMessageId?: bigint,
  answerRequestId?: string,
  answerArchived = false
) {
  return chatMessageSchema.parse({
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
    versions: [
      {
        id: 3n,
        number: 1n,
        origin: 'typed',
        instruction: null,
        status: 'complete',
        text: 'Why does this happen?',
        basedOn: null,
        createdAt: 1n
      }
    ],
    parts: [],
    citations: [],
    question: {
      kind,
      origin: 'automatic',
      versionId: 3n,
      answerMessageId,
      answerRequestId,
      answerArchived
    }
  });
}

function mount(
  { rpcTestTransport, render }: Pick<ClientTestContext, 'rpcTestTransport' | 'render'>,
  message = note(),
  versionId = message.activeVersionId!
) {
  const fixture = rpcTestTransport(async (tag, input) => {
    if (tag === 'notes.answerQuestion')
      return {
        requestId: 'answer',
        noteId: 1n,
        messageId: 2n,
        versionId: 3n,
        ...(await answer(input))
      };

    if (tag === 'notes.setMessageKind') return mark(input);

    if (tag === 'notes.setItemArchived') return restore(input);

    if (tag === 'workflows.executions') {
      const page = await executions(input);

      return {
        next: null,
        ...page,
        items: page.items.map((item: object) => ({
          workflow: 'reply',
          correlationId: 'request-1',
          failureKind: null,
          configurationWaitReason: null,
          canCancel: false,
          createdAtMs: 1n,
          updatedAtMs: 1n,
          ...item
        }))
      };
    }

    throw new StudyError('unsupported', tag);
  });
  const Provider = fixture.wrapper;
  const view = render(
    <Provider>
      <QuestionActions message={message} versionId={versionId}>
        {(action) => (
          <ChatMessageActionToolbar aria-label="NoteItemActions">{action}</ChatMessageActionToolbar>
        )}
      </QuestionActions>
    </Provider>
  );

  return {
    ...view,
    notify: fixture.notify,
    update: (next: typeof message) =>
      view.rerender(
        <Provider>
          <QuestionActions message={next} versionId={versionId}>
            {(action) => (
              <ChatMessageActionToolbar aria-label="NoteItemActions">
                {action}
              </ChatMessageActionToolbar>
            )}
          </QuestionActions>
        </Provider>
      )
  };
}

test('puts Answer inside the message toolbar', ({ expect }) => {
  mount({ rpcTestTransport, render });
  const toolbar = within(screen.getByRole('group', { name: 'NoteItemActions' }));

  expect(toolbar.getByRole('button', { name: 'NoteAnswerQuestion' })).toBeVisible();
});

test('answers the displayed question once while its request is pending', async ({ expect }) => {
  let resolve!: (value: unknown) => void;

  answer.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  mount({ rpcTestTransport, render });
  const button = screen.getByRole('button', { name: 'NoteAnswerQuestion' });

  fireEvent.click(button);
  await waitFor(() => expect(button).toBeDisabled());
  fireEvent.click(button);
  expect(answer).toHaveBeenCalledExactlyOnceWith({
    messageId: 2n,
    expectedActiveVersionId: 3n
  });
  resolve({});
  await waitFor(() => expect(button).toBeEnabled());
});

test('lets users correct automatic question detection', async ({ expect }) => {
  mark.mockResolvedValueOnce(note('note'));
  mount({ rpcTestTransport, render });
  fireEvent.click(screen.getByRole('button', { name: 'NoteMarkAsNote' }));
  await waitFor(() =>
    expect(mark).toHaveBeenCalledExactlyOnceWith({
      messageId: 2n,
      expectedActiveVersionId: 3n,
      kind: 'note'
    })
  );
});

test('lets users mark an ordinary note as a question', async ({ expect }) => {
  mark.mockResolvedValueOnce(note());
  mount({ rpcTestTransport, render }, note('note'));
  expect(screen.queryByRole('button', { name: 'NoteAnswerQuestion' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'NoteMarkAsQuestion' }));
  await waitFor(() =>
    expect(mark).toHaveBeenCalledExactlyOnceWith({
      messageId: 2n,
      expectedActiveVersionId: 3n,
      kind: 'question'
    })
  );
});

test.for(['pending', 'complete'] as const)(
  'keeps an in-place %s answer in the original entry without a separate answer link',
  (status, { expect }) => {
    const message = note('question', 2n, 'answer-in-place');
    const answerVersion = {
      ...message.versions[0]!,
      id: versionIdSchema.parse(4n),
      number: 2n,
      origin: 'answer' as const,
      status,
      text: status === 'complete' ? '**Question**\n\nWhy?\n\n**Answer**\n\nBecause.' : '',
      basedOn: message.activeVersionId
    };

    mount(
      { rpcTestTransport, render },
      {
        ...message,
        activeVersionId: status === 'complete' ? answerVersion.id : message.activeVersionId,
        versions: [...message.versions, answerVersion],
        question: { ...message.question!, answerVersionId: answerVersion.id }
      }
    );
    expect(screen.queryByRole('button', { name: 'NoteViewAnswer' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'NoteAnswerQuestion' })).toBeNull();
    const mark = screen.getByRole('button', { name: 'NoteMarkAsNote' });

    if (status === 'pending') {
      expect(screen.getByRole('status')).toHaveTextContent('NoteThinking');
      expect(mark).toBeDisabled();
    } else expect(mark).toBeEnabled();
  }
);

test('disables question mutations while browsing historical content', ({ expect }) => {
  const message = note();

  mount({ rpcTestTransport, render }, message, versionIdSchema.parse(9n));
  expect(screen.getByRole('button', { name: 'NoteMarkAsQuestion' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'NoteAnswerQuestion' })).toBeNull();
});

test('links to an existing answer instead of creating another', ({ expect }) => {
  const target = document.createElement('div');

  target.id = 'notebook-1-message-8';
  target.tabIndex = -1;
  target.scrollIntoView = vi.fn();
  document.body.append(target);
  mount({ rpcTestTransport, render }, note('question', 8n));
  fireEvent.click(screen.getByRole('button', { name: 'NoteViewAnswer' }));
  expect(document.activeElement).toBe(target);
  expect(target.scrollIntoView).toHaveBeenCalledOnce();
  expect(answer).not.toHaveBeenCalled();
  target.remove();
});

test('offers a safe retry after an answer request fails', async ({ expect }) => {
  answer
    .mockRejectedValueOnce(new StudyError('transient', 'Unavailable'))
    .mockResolvedValueOnce({});
  mount({ rpcTestTransport, render });
  fireEvent.click(screen.getByRole('button', { name: 'NoteAnswerQuestion' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(answer).toHaveBeenCalledTimes(2));
  expect(answer).toHaveBeenLastCalledWith({ messageId: 2n, expectedActiveVersionId: 3n });
});

test('does not classify assistant messages or document pages', ({ expect }) => {
  const message = note();
  const view = mount({ rpcTestTransport, render }, { ...message, role: 'assistant' });

  expect(screen.queryByRole('button')).toBeNull();
  view.unmount();
  mount({ rpcTestTransport, render }, { ...message, format: 'document' });
  expect(screen.queryByRole('button')).toBeNull();
});

test.for(['failed', 'cancelled'])(
  'retries a terminal %s answer through the same question target',
  async (state, { expect }) => {
    executions.mockResolvedValue({
      items: [
        {
          id: 'execution',
          outcome: state === 'failed' ? 'failure' : null,
          status: state === 'failed' ? 'completed' : 'cancelled'
        }
      ]
    });
    answer.mockResolvedValueOnce({});
    mount({ rpcTestTransport, render }, note('question', 8n, 'request-1'));
    fireEvent.click(await screen.findByRole('button', { name: 'NoteRetryAnswer' }));
    await waitFor(() =>
      expect(answer).toHaveBeenCalledExactlyOnceWith({
        messageId: 2n,
        expectedActiveVersionId: 3n
      })
    );
  }
);

test('says why an answer failed and leads to Settings', async ({ expect }) => {
  vi.mocked(useAiReadiness).mockReturnValue('setup');
  executions.mockResolvedValue({
    items: [{ id: 'execution', outcome: 'failure', failureKind: 'auth', status: 'completed' }]
  });
  mount({ rpcTestTransport, render }, note('question', 8n, 'request-1'));
  expect(await screen.findByText('AiFailureAuth')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'AiReadinessOpenSettings' }));
  fireEvent.click(screen.getByRole('button', { name: 'NoteRetryAnswer' }));
  expect(openAiSettings).toHaveBeenCalledTimes(2);
  expect(answer).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled();
});

test('names a failed answer and asks again from its card', async ({ expect }) => {
  executions.mockResolvedValue({
    items: [
      { id: 'execution', outcome: 'failure', failureKind: 'rate_limited', status: 'completed' }
    ]
  });
  mount({ rpcTestTransport, render }, note('question', 8n, 'request-1'));
  expect(await screen.findByText('NoteAnswerFailed')).toBeVisible();
  expect(screen.getByText('AiFailureRateLimited')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(answer).toHaveBeenCalledOnce());
});

test('also says that readiness is unknown after an answer failed for want of a provider', async ({
  expect
}) => {
  vi.mocked(useAiReadiness).mockReturnValue('unavailable');
  executions.mockResolvedValue({
    items: [{ id: 'execution', outcome: 'failure', failureKind: 'auth', status: 'completed' }]
  });
  mount({ rpcTestTransport, render }, note('question', 8n, 'request-1'));
  expect(await screen.findByText('AiFailureAuth')).toBeVisible();
  expect(screen.getByText('AiReadinessUnavailable')).toBeVisible();
});

test('checks an unreadable AI setup again instead of opening Settings', async ({ expect }) => {
  vi.mocked(useAiReadiness).mockReturnValue('unavailable');
  const reads = vi.fn();

  mount(
    {
      rpcTestTransport: (handler) =>
        rpcTestTransport((tag, input) => {
          if (tag === 'auth.status') reads();

          return handler(tag, input);
        }),
      render
    },
    note()
  );
  const ask = screen.getByRole('button', { name: 'NoteAnswerQuestion' });

  await waitFor(() => expect(reads).toHaveBeenCalledOnce());
  expect(ask).not.toHaveAttribute('aria-haspopup');
  fireEvent.click(ask);
  await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
  expect(openAiSettings).not.toHaveBeenCalled();
  expect(answer).not.toHaveBeenCalled();
});

test('restores an archived answer through its note membership', async ({ expect }) => {
  restore.mockResolvedValueOnce(undefined);
  mount({ rpcTestTransport, render }, note('question', 8n, 'request-1', true));
  fireEvent.click(screen.getByRole('button', { name: 'NoteRestoreAnswer' }));
  await waitFor(() =>
    expect(restore).toHaveBeenCalledExactlyOnceWith({
      noteId: 1n,
      target: { kind: 'message', id: 8n },
      archived: false
    })
  );
  expect(answer).not.toHaveBeenCalled();
});

test('uses the authoritative receipt after a linked answer is deleted', async ({ expect }) => {
  answer.mockResolvedValueOnce({ messageId: 8n, requestId: 'old-request' });
  const view = mount({ rpcTestTransport, render });

  fireEvent.click(screen.getByRole('button', { name: 'NoteAnswerQuestion' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'NoteMarkAsNote' })).toBeEnabled());
  view.update(note());
  expect(screen.getByRole('button', { name: 'NoteAnswerQuestion' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'NoteViewAnswer' })).toBeNull();
});

test.for(['completed', 'cancelled', 'running'])(
  'observes authoritative answer updates without a component polling timer: %s',
  async (status, { expect }) => {
    executions.mockResolvedValue({
      items: [{ id: 'execution', status, outcome: status === 'completed' ? 'success' : null }]
    });
    const view = mount({ rpcTestTransport, render }, note('question', 8n, 'request-1'));

    await waitFor(() => expect(executions).toHaveBeenCalledOnce());
    await act(async () => {
      await view.notify();
    });
    expect(executions).toHaveBeenCalledTimes(2);
  }
);

test('leads from marking a question to Settings without a provider but permits marking it back', ({
  expect
}) => {
  vi.mocked(useAiReadiness).mockReturnValue('setup');
  const view = mount({ rpcTestTransport, render }, note('note'));
  const question = screen.getByRole('button', { name: 'NoteMarkAsQuestion' });

  expect(question).toBeEnabled();
  expect(question).toHaveAttribute('aria-haspopup', 'dialog');
  fireEvent.click(question);
  expect(openAiSettings).toHaveBeenCalledOnce();
  expect(mark).not.toHaveBeenCalled();
  view.update(note('question'));
  const plain = screen.getByRole('button', { name: 'NoteMarkAsNote' });

  expect(plain).toBeEnabled();
  fireEvent.click(plain);
});

test('removes an AI retry after provider setup is removed and restores it afterward', async ({
  expect
}) => {
  answer.mockRejectedValueOnce(new StudyError('transient', 'Unavailable'));
  const message = note();
  const view = mount({ rpcTestTransport, render }, message);

  fireEvent.click(screen.getByRole('button', { name: 'NoteAnswerQuestion' }));
  await screen.findByRole('button', { name: 'Retry' });
  vi.mocked(useAiReadiness).mockReturnValue('setup');
  view.update(message);
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(answer).toHaveBeenCalledTimes(1);
  vi.mocked(useAiReadiness).mockReturnValue('ready');
  view.update(message);
  expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
});
