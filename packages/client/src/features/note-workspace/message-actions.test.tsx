import { catalogs } from '@study/localization';
import { chatMessageSchema, StudyError } from '@study/server/api';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import { readyVoiceStatus } from '#client/test/page-values.ts';
import { test } from '#client/test/scenarios.tsx';

import type { MessageActions as MessageActionsView } from './message-actions';
import type * as MessageActionQueries from './message-actions.queries';
import type * as NoteQueries from './note-workspace.queries';

const copy = catalogs.english;

const message = chatMessageSchema.parse({
  id: 1n,
  noteId: 2n,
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
      status: 'complete',
      text: 'Original field notes',
      basedOn: null,
      instruction: null,
      createdAt: 1n
    }
  ],
  parts: [],
  citations: []
});

let MessageActions: typeof MessageActionsView;

let messageActionDraft: typeof MessageActionQueries.messageActionDraft;

let execute: ReturnType<typeof vi.fn>;

const readiness = { state: 'ready' };

test.beforeEach(async ({ moduleMocks }) => {
  readiness.state = 'ready';
  execute = vi.fn(async () => ({ requestId: 'dictated-instruction' }));
  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: () => readiness.state }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/host.ts', async (original) => ({
      ...(await original<typeof Host>()),
      microphoneAvailable: () => true,
      captureMicrophone: async () => ({ stop: async () => [0.5], cancel: () => {} })
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/features/note-workspace/note-workspace.queries', async (original) => ({
      ...(await original<typeof NoteQueries>()),
      ask: execute,
      rewriteNote: execute
    }))
  );
  ({ MessageActions } = await import('./message-actions'));
  ({ messageActionDraft } = await import('./message-actions.queries'));
});

test.for([
  { mode: 'ask', action: copy.NoteAsk, input: { text: 'Explain the water cycle.' } },
  {
    mode: 'instruction',
    action: copy.NoteApplyAction,
    input: { instruction: 'Explain the water cycle.' }
  }
] as const)(
  'holds the $mode action until the dictated instruction can be included',
  async ({ mode, action, input }, { expect }) => {
    const recognition = Promise.withResolvers<{ text: string }>();
    const transcribe = vi.fn(() => recognition.promise);
    const fixture = rpcTestTransport(async (tag) => {
      if (tag === 'voice.status') return readyVoiceStatus;

      if (tag === 'settings.voiceSettings') return { filterSilence: true };

      if (tag === 'voice.transcribe') return transcribe();

      if (tag === 'notes.noteSelection') return { revision: 1n, targets: [] };

      if (tag === 'notes.message') return message;

      throw new Error(`Unexpected ${tag}`);
    });

    messageActionDraft(message.noteId, message.id).set({
      mode,
      targetVersionId: message.activeVersionId!,
      targetText: 'Original field notes',
      text: '',
      instruction: 'Explain the'
    });
    render(
      <MessageActions message={message} versionId={message.activeVersionId!} onActive={() => {}} />,
      { wrapper: fixture.wrapper }
    );
    const dialog = within(await screen.findByRole('dialog'));
    const submit = dialog.getByRole('button', { name: action });
    const user = userEvent.setup();

    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(dialog.getByRole('textbox', { name: copy.NoteInstructions }));
    await user.keyboard('{End}');
    await user.click(await dialog.findByRole('button', { name: copy.VoiceStart }));
    await user.click(await dialog.findByRole('button', { name: copy.VoiceStop }));
    await waitFor(() => expect(transcribe).toHaveBeenCalledOnce());
    expect(submit).toBeDisabled();
    await user.click(submit);
    expect(execute).not.toHaveBeenCalled();
    recognition.resolve({ text: 'water cycle.' });
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    await waitFor(() => expect(execute).toHaveBeenCalledWith(expect.objectContaining(input)));
  }
);

function mountDialog(mode: 'improve' | 'ask') {
  const fixture = rpcTestTransport(async (tag) => {
    if (tag === 'voice.status') return readyVoiceStatus;

    if (tag === 'settings.voiceSettings') return { filterSilence: true };

    if (tag === 'notes.noteSelection') return { revision: 1n, targets: [] };

    if (tag === 'notes.message') return message;

    throw new Error(`Unexpected ${tag}`);
  });

  messageActionDraft(message.noteId, message.id).set({
    mode,
    targetVersionId: message.activeVersionId!,
    targetText: 'Original field notes',
    text: '',
    instruction: 'Explain the water cycle.'
  });
  render(
    <MessageActions message={message} versionId={message.activeVersionId!} onActive={() => {}} />,
    { wrapper: fixture.wrapper }
  );
}

test.for([
  { kind: 'auth', mode: 'improve', action: copy.NoteApplyAction, cause: copy.AiFailureAuth },
  { kind: 'config', mode: 'ask', action: copy.NoteAsk, cause: copy.AiFailureConfig }
] as const)(
  'lets the $mode dialog close after the provider refuses the request with $kind',
  async ({ kind, mode, action, cause }, { expect }) => {
    execute.mockRejectedValue(new StudyError(kind, 'Refused'));
    mountDialog(mode);
    const user = userEvent.setup();
    const dialog = within(await screen.findByRole('dialog'));
    const submit = dialog.getByRole('button', { name: action });

    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    expect(await dialog.findByText(cause)).toBeVisible();
    expect(dialog.queryByText(copy.NoteItemActionUncertain)).toBeNull();
    expect(dialog.queryByText(copy.NoteAskRetryHelp)).toBeNull();
    expect(dialog.getByRole('button', { name: copy.AiReadinessOpenSettings })).toBeEnabled();
    expect(submit).toBeEnabled();
    await user.click(dialog.getByRole('button', { name: copy.NoteCancel }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(cause)).toBeNull();
  }
);

test('says that the provider could not be checked beside an earlier refusal', async ({
  expect
}) => {
  execute.mockImplementation(async () => {
    readiness.state = 'unavailable';

    throw new StudyError('auth', 'Refused');
  });
  mountDialog('improve');
  const dialog = within(await screen.findByRole('dialog'));
  const submit = dialog.getByRole('button', { name: copy.NoteApplyAction });

  await userEvent.click(submit);
  expect(await dialog.findByText(copy.AiFailureAuth)).toBeVisible();
  expect(submit).toBeDisabled();
  expect(dialog.getByText(copy.AiReadinessUnavailable)).toBeVisible();
});

test('keeps the dialog open while the outcome of a request is unconfirmed', async ({ expect }) => {
  execute.mockRejectedValue(new StudyError('transient', 'Connection lost'));
  mountDialog('improve');
  const user = userEvent.setup();
  const dialog = within(await screen.findByRole('dialog'));

  await user.click(dialog.getByRole('button', { name: copy.NoteApplyAction }));
  expect(await dialog.findByText(copy.NoteItemActionUncertain)).toBeVisible();
  expect(dialog.getByRole('button', { name: copy.NoteCancel })).toBeDisabled();
  expect(dialog.queryByRole('button', { name: copy.Close })).toBeNull();
});
import type * as Host from '#client/lib/host.ts';
