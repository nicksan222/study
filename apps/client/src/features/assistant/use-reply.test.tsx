import { agentProgressPageSchema, assistantAgentNames } from '@study/server/api';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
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

test('explains sign-in failures and retries the same Assistant message', async ({ expect }) => {
  api.thread.mockResolvedValue({
    items: [message('user', 'Explain.', 1n), message('assistant', '', 2n, true)],
    next: null
  });
  api.executions.mockResolvedValue({
    items: [
      {
        ...execution,
        status: 'completed',
        outcome: 'failure',
        failureKind: 'auth',
        canCancel: false
      }
    ],
    next: null
  });
  api.reanswer.mockResolvedValue({
    requestId: 'retry',
    noteId: 91n,
    messageId: 2n,
    versionId: 3n
  });
  await mountAssistant();
  expect(await screen.findByText('Connect an AI provider to get a reply')).toBeInTheDocument();
  expect(screen.getByText(/then send it again/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Send again' }));
  await waitFor(() => expect(api.reanswer).toHaveBeenCalledWith({ messageId: 2n }));
});

test('shows setup while a reply waits on provider configuration without offering a resend', async ({
  expect
}) => {
  api.thread.mockResolvedValue({
    items: [message('user', 'Explain.', 1n), message('assistant', '', 2n, true)],
    next: null
  });
  api.executions.mockResolvedValue({
    items: [{ ...execution, status: 'suspended', configurationWaitReason: 'auth' }],
    next: null
  });
  await mountAssistant();
  expect(await screen.findByText('Connect an AI provider to get a reply')).toBeInTheDocument();
  expect(screen.getByText(/the reply continues/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open settings' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send again' })).not.toBeInTheDocument();
});
