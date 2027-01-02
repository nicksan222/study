import { agentProgressPageSchema, assistantAgentNames } from '@study/server/api';
import type { ErrorKind } from '@study/server/api';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import type { AssistantHarness } from '#client/test/assistant.tsx';
import { test } from '#client/test/scenarios.tsx';

const execution = {
  id: 'run',
  workflow: 'notes.reply',
  correlationId: 'reply',
  status: 'running',
  outcome: null,
  failureKind: null,
  configurationWaitReason: null,
  canCancel: true,
  createdAtMs: 1n,
  updatedAtMs: 1n
};

let api: AssistantHarness['api'];

let message: AssistantHarness['message'];

let mountAssistant: AssistantHarness['mountAssistant'];

/** The composer keeps an empty alert region mounted, so the failure is the one with text. */
function shownFailure() {
  return waitFor(() => {
    const shown = screen.getAllByRole('alert').find((alert) => alert.textContent);

    if (!shown) throw new Error('No failure is shown');

    return shown;
  });
}

test.beforeEach(({ assistant, moduleMocks }) => {
  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: () => 'ready' }))
  );
  api = assistant.api;
  message = assistant.message;
  mountAssistant = assistant.mountAssistant;
});

test('renders streamed snapshots without duplicating text and stops the exact execution', async ({
  expect
}) => {
  api.thread.mockResolvedValue({
    items: [message('user', 'Explain.', 1n), message('assistant', '', 2n, true)],
    next: null
  });
  api.executions.mockResolvedValue({ items: [execution], next: null });
  api.cancel.mockResolvedValue(execution);
  const { notify } = await mountAssistant();

  await waitFor(() => expect(api.progress).toHaveBeenCalled());
  const update = (text: string) =>
    agentProgressPageSchema.parse([
      {
        runId: 'r',
        executionId: 'run',
        executionStatus: 'running',
        agentId: assistantAgentNames.assistant,
        mode: 'text',
        status: 'running',
        failureKind: null,
        configurationWaitReason: null,
        text,
        tools: [],
        revision: 1n,
        updatedAtMs: 1n
      }
    ]);

  api.progress.mockResolvedValue(update('First **part**'));
  await act(async () => {
    await notify();
  });
  expect(await screen.findByText('part')).toBeInTheDocument();
  api.progress.mockResolvedValue(update('First **part**, then more.'));
  await act(async () => {
    await notify();
  });
  expect(screen.getByRole('article', { name: 'Assistant' })).toHaveTextContent(
    'First part, then more.'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Stop reply' }));
  await waitFor(() => expect(api.cancel).toHaveBeenCalledWith({ id: 'run', mode: 'safe' }));
});

function failedReply(failureKind: ErrorKind) {
  api.thread.mockResolvedValue({
    items: [message('user', 'Explain.', 1n), message('assistant', '', 2n, true)],
    next: null
  });
  api.executions.mockResolvedValue({
    items: [
      { ...execution, status: 'completed', outcome: 'failure', failureKind, canCancel: false }
    ],
    next: null
  });
}

test('explains a sign-in failure, leads to Settings and sends the same message again', async ({
  expect
}) => {
  failedReply('auth');
  api.reanswer.mockResolvedValue({
    requestId: 'retry',
    noteId: 91n,
    messageId: 2n,
    versionId: 3n
  });
  await mountAssistant();
  const failure = await shownFailure();

  expect(failure).toHaveTextContent(
    'Study can’t use your AI provider. Check its connection in Settings.'
  );
  expect(failure).toHaveTextContent('Your message is kept.');
  expect(screen.queryByRole('link', { name: /settings/i })).not.toBeInTheDocument();
  fireEvent.click(within(failure).getByRole('button', { name: 'Open Settings' }));
  fireEvent.click(within(failure).getByRole('button', { name: 'Send again' }));
  await waitFor(() => expect(api.reanswer).toHaveBeenCalledWith({ messageId: 2n }));
});

test.for([
  ['rate_limited', /reached its limit/, true],
  ['model_unavailable', /chosen model isn’t available/, true],
  ['transient', /didn’t respond/, false],
  ['internal', /^The reply didn’t arriveYour message is kept/, false]
] as const)(
  'a reply failed as %s states its own cause',
  async ([kind, cause, settings], { expect }) => {
    failedReply(kind);
    await mountAssistant();
    const failure = await shownFailure();

    expect(failure).toHaveTextContent(cause);
    expect(within(failure).queryAllByRole('button', { name: 'Open Settings' })).toHaveLength(
      settings ? 1 : 0
    );
    expect(within(failure).getByRole('button', { name: 'Send again' })).toBeEnabled();
  }
);

test.for([
  ['auth', /until your AI provider is connected/],
  ['config', /until your AI provider and model are set up/],
  ['model_unavailable', /chosen model isn’t available/]
] as const)(
  'a reply parked on %s says why and continues by itself',
  async ([reason, cause], { expect }) => {
    failedReply('internal');
    api.executions.mockResolvedValue({
      items: [{ ...execution, status: 'suspended', configurationWaitReason: reason }],
      next: null
    });
    await mountAssistant();
    const title = await screen.findByText('The reply is waiting');
    const failure = title.closest<HTMLElement>('[role="status"]')!;

    expect(failure).toHaveTextContent(cause);
    expect(failure).toHaveTextContent(/continues by itself/);
    expect(within(failure).getByRole('button', { name: 'Open Settings' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Send again' })).not.toBeInTheDocument();
  }
);

test('a reply whose status cannot be read offers to read it again instead of thinking forever', async ({
  expect
}) => {
  failedReply('internal');
  api.executions.mockResolvedValue({ items: [execution], next: null });
  api.provenance.mockRejectedValueOnce(new Error('Disconnected'));
  await mountAssistant();
  const failure = await shownFailure();

  expect(failure).toHaveTextContent('Couldn’t check this reply');
  expect(screen.queryByText('Thinking…')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.getByText('Thinking…')).toBeInTheDocument());
  expect(failure).not.toBeInTheDocument();
});

test('a reply without a request left can be sent again or replaced by a new question', async ({
  expect
}) => {
  failedReply('internal');
  api.provenance.mockResolvedValue({ state: 'unavailable', requestId: null });
  await mountAssistant();
  const failure = await shownFailure();

  expect(failure).toHaveTextContent('The reply didn’t arrive');
  expect(screen.queryByText('Thinking…')).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
    target: { value: 'Another question' }
  });
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled();
  fireEvent.click(within(failure).getByRole('button', { name: 'Send again' }));
  await waitFor(() => expect(api.reanswer).toHaveBeenCalledWith({ messageId: 2n }));
});
