import { StudyError, noteIdSchema, chatMessageSchema } from '@study/server/api';
import { TooltipProvider } from '@study/ui';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useMemo } from 'react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

let MessageActions: typeof MessageActionsModule.MessageActions;

let messageActionDraft: typeof MessageActionsQueriesModule.messageActionDraft;

import type * as MessageActionsModule from './message-actions';
import type * as MessageActionsQueriesModule from './message-actions.queries';
import type * as NoteQueries from './note-workspace.queries';
import type * as NoteWorkspaceQueriesModule from './note-workspace.queries';

let noteWorkspaceQueries: typeof NoteWorkspaceQueriesModule;

let rpc: ReturnType<typeof createRpc>;

const id = noteIdSchema.parse(501n);

const message = chatMessageSchema.parse({
  id: 71n,
  noteId: id,
  role: 'user',
  threadRoot: null,
  replyTo: null,
  activeVersionId: 81n,
  recordingId: null,
  recordingMs: null,
  recordedIn: null,
  createdAt: 1n,
  versions: [
    {
      id: 80n,
      number: 1n,
      origin: 'typed',
      status: 'complete',
      text: 'Historical note',
      basedOn: null,
      instruction: null,
      createdAt: 1n
    },
    {
      id: 81n,
      number: 2n,
      origin: 'edited',
      status: 'complete',
      text: 'Current note',
      basedOn: 80n,
      instruction: null,
      createdAt: 2n
    }
  ],
  parts: [],
  citations: []
});

function CanvasProvider({
  rpcHandlersTransport,
  children
}: {
  rpcHandlersTransport: ClientTestContext['rpcHandlersTransport'];
  children: ReactNode;
}) {
  const fixture = useMemo(
    () =>
      rpcHandlersTransport({
        'sources.conversionStrategies': rpc.strategies,
        'notes.convertMessage': rpc.convert,
        'notes.message': rpc.message,
        'notes.setItemArchived': rpc.archive,
        'notes.noteSelection': async () => ({ revision: 8n, targets: [] }),
        'workflows.executions': async () => ({ items: [], next: null })
      }),
    [rpcHandlersTransport]
  );

  return <fixture.wrapper>{children}</fixture.wrapper>;
}

function mount(
  { render, rpcHandlersTransport }: Pick<ClientTestContext, 'render' | 'rpcHandlersTransport'>,
  node: ReactNode
) {
  return render(
    <CanvasProvider rpcHandlersTransport={rpcHandlersTransport}>{node}</CanvasProvider>
  );
}

const actions = (versionId = message.activeVersionId!, value = message) => (
  <MessageActions message={value} versionId={versionId} onActive={() => {}} />
);

function createRpc() {
  return {
    message: vi.fn(),
    archive: vi.fn(),
    convert: vi.fn(),
    strategies: vi.fn()
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  rpc = createRpc();

  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: () => 'ready' }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({
      useI18n: () => ({ t: (key: string) => key, locale: 'english', date: String })
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/features/note-workspace/note-workspace.queries', async (load) => {
      const actual = await load<typeof NoteQueries>();

      return {
        ...actual,
        ask: vi.fn(),
        editNote: vi.fn(),
        rewriteNote: vi.fn(),
        reanswerNote: vi.fn(),
        activateVersion: vi.fn()
      };
    })
  );

  ({ MessageActions } = await import('./message-actions'));
  ({ messageActionDraft } = await import('./message-actions.queries'));
  noteWorkspaceQueries = await import('./note-workspace.queries');
});

test.beforeEach(() => {
  vi.resetAllMocks();
  rpc.message.mockResolvedValue(message);
  rpc.strategies.mockResolvedValue([
    { id: 'chatgpt', name: 'ChatGPT', supportedInputs: ['text', 'pdf'] }
  ]);
});
test.afterEach(() => {
  cleanup();
});

test.for([
  ['NoteImprove', 'improve'],
  ['NoteSummarize', 'summarize']
] as const)(
  'targets the exact message for %s and retains its request receipt',
  async ([label, origin], { expect }) => {
    vi.mocked(noteWorkspaceQueries.rewriteNote).mockResolvedValue({
      requestId: 'rewrite-exact',
      noteId: id,
      messageId: message.id,
      versionId: message.activeVersionId!
    });
    mount({ render, rpcHandlersTransport }, actions());
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: label }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText(/^NoteItemTransformScope/)).toBeVisible();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'NoteApplyAction' }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await waitFor(() =>
      expect(noteWorkspaceQueries.rewriteNote).toHaveBeenCalledWith({
        messageId: message.id,
        origin,
        instruction: undefined
      })
    );
  }
);

test('keeps the edit payload and write fence across remounts until the original receipt', async ({
  expect
}) => {
  let accept!: (value: typeof message) => void;

  vi.mocked(noteWorkspaceQueries.editNote).mockImplementation(
    () =>
      new Promise((resolve) => {
        accept = resolve;
      })
  );
  const first = mount({ render, rpcHandlersTransport }, actions());

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    const input = screen.getByRole('textbox');

    await userEvent.clear(input);
    await userEvent.type(input, 'Edited note', { skipClick: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteSaveNote' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await waitFor(() =>
    expect(noteWorkspaceQueries.editNote).toHaveBeenCalledWith({
      messageId: message.id,
      text: 'Edited note'
    })
  );
  first.unmount();
  mount({ render, rpcHandlersTransport }, actions());
  expect(screen.getByRole('button', { name: 'NoteSaveNote' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'NoteBackToNotebook' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'NoteDiscardEdits' })).toBeDisabled();
  await act(async () => accept(message));
  await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
  expect(noteWorkspaceQueries.editNote).toHaveBeenCalledTimes(1);
});

test('does not rewrite a changed active version or silently use a historical version', async ({
  expect
}) => {
  rpc.message.mockResolvedValue({ ...message, activeVersionId: message.versions[0]!.id });
  mount({ render, rpcHandlersTransport }, actions());
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteImprove', hidden: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteApplyAction' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await screen.findByRole('alert');
  expect(noteWorkspaceQueries.rewriteNote).not.toHaveBeenCalled();
});

test('offers explicit historical activation and sends setActiveVersion with its exact identity', async ({
  expect
}) => {
  vi.mocked(noteWorkspaceQueries.activateVersion).mockResolvedValue(message);
  mount({ render, rpcHandlersTransport }, actions(message.versions[0]!.id));
  expect(screen.getByRole('button', { name: 'NoteImprove', hidden: true })).toBeDisabled();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteUseVersion' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteApplyAction' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await waitFor(() =>
    expect(noteWorkspaceQueries.activateVersion).toHaveBeenCalledWith({
      messageId: message.id,
      versionId: message.versions[0]!.id
    })
  );
});

test('never replays a rewrite after uncertain acceptance and remount', async ({ expect }) => {
  vi.mocked(noteWorkspaceQueries.rewriteNote).mockRejectedValue(
    new StudyError('transient', 'Unconfirmed')
  );
  const first = mount({ render, rpcHandlersTransport }, actions());

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteImprove', hidden: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteApplyAction' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await screen.findByText('NoteItemActionUncertain');
  first.unmount();
  mount({ render, rpcHandlersTransport }, actions());
  expect(screen.getByRole('button', { name: 'NoteImprove', hidden: true })).toBeDisabled();
  expect(noteWorkspaceQueries.rewriteNote).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});

test('sends custom instructions only to the chosen message', async ({ expect }) => {
  vi.mocked(noteWorkspaceQueries.rewriteNote).mockResolvedValue({
    requestId: 'custom',
    noteId: id,
    messageId: message.id,
    versionId: message.activeVersionId!
  });
  mount({ render, rpcHandlersTransport }, actions());
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteCustomTransform', hidden: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Use shorter sentences' }
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteApplyAction' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await waitFor(() =>
    expect(noteWorkspaceQueries.rewriteNote).toHaveBeenCalledWith({
      messageId: message.id,
      origin: 'instruction',
      instruction: 'Use shorter sentences'
    })
  );
});

test('offers editing actions without Ask for existing entries', ({ expect }) => {
  const assistant = { ...message, role: 'assistant' as const, replyTo: message.id };

  mount({ render, rpcHandlersTransport }, actions(message.activeVersionId!, assistant));
  expect(screen.queryByRole('button', { name: 'NoteAsk' })).toBeNull();
  expect(screen.getByRole('button', { name: 'NoteImprove', hidden: true })).toBeVisible();
  expect(noteWorkspaceQueries.reanswerNote).not.toHaveBeenCalled();
  expect(noteWorkspaceQueries.ask).not.toHaveBeenCalled();
});

test('retains exact retry identity for an Ask operation already stored before the capture-only UI', async ({
  expect
}) => {
  vi.mocked(noteWorkspaceQueries.ask).mockResolvedValue({ requestId: 'ask-exact' } as Awaited<
    ReturnType<typeof noteWorkspaceQueries.ask>
  >);
  const input = {
    noteId: id,
    expectedSelectionRevision: 8n,
    intentKey: 'retained-quoted-ask',
    text: 'Why is this true?',
    instruction: JSON.stringify({
      targetMessageId: '71',
      targetVersionId: '81',
      targetText: 'Current note'
    })
  };

  messageActionDraft(id, message.id).set({
    text: '',
    instruction: '',
    error: new StudyError('transient', 'Unconfirmed'),
    attempt: {
      action: 'ask',
      versionId: message.versions[1]!.id,
      text: '',
      instruction: '',
      askInput: input
    }
  });
  const first = mount({ render, rpcHandlersTransport }, actions());

  expect(screen.queryByRole('button', { name: 'NoteAsk' })).toBeNull();
  first.unmount();
  mount({ render, rpcHandlersTransport }, actions());
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(noteWorkspaceQueries.ask).toHaveBeenCalledExactlyOnceWith(input));
});

test('hands focus to the item editor and restores the invoking action on cancel', async ({
  expect
}) => {
  mount({ render, rpcHandlersTransport }, actions());
  const trigger = screen.getByRole('button', { name: 'NoteEditNote' });

  trigger.focus();
  await act(async () => {
    fireEvent.click(trigger);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'NoteEditNote' })).toHaveFocus());
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'NoteDiscardEdits' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.queryByRole('button', { name: 'NoteVersions' })).toBeNull();
});

test('keeps editing actions disabled on a historical version', ({ expect }) => {
  mount({ render, rpcHandlersTransport }, actions(message.versions[0]!.id));
  expect(screen.getByRole('button', { name: 'NoteEditNote' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'NoteImprove', hidden: true })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'NoteUseVersion' })).toBeEnabled();
});

function VersionedNote({ value = message }: { value?: typeof message }) {
  const [versionId, setVersionId] = useState(value.activeVersionId!);

  return (
    <MessageActions
      message={value}
      versionId={versionId}
      onActive={() => setVersionId(value.activeVersionId!)}
      onVersionChange={setVersionId}
    >
      <p>{value.versions.find((version) => version.id === versionId)?.text}</p>
    </MessageActions>
  );
}

test('browses exact saved versions with inline boundaries and a Latest badge without activating them', async ({
  expect
}) => {
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  expect(screen.getByRole('button', { name: 'NoteNextVersion' })).toBeDisabled();
  expect(screen.getByText('NoteVersionLatest')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'NotePreviousVersion' }));
  expect(screen.getByText('Historical note')).toBeVisible();
  expect(screen.getByText('1', { selector: '[role="status"]' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'NotePreviousVersion' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'NoteUseVersion' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'NoteNextVersion' }));
  expect(screen.getByText('Current note')).toBeVisible();
  expect(screen.getByText('NoteVersionLatest')).toBeVisible();
  expect(noteWorkspaceQueries.activateVersion).not.toHaveBeenCalled();
});

test('keeps version browsing disabled while an edit or uncertain write owns the note and restores it after review', async ({
  expect
}) => {
  vi.mocked(noteWorkspaceQueries.editNote).mockRejectedValue(
    new StudyError('transient', 'Uncertain edit')
  );
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'NotePreviousVersion', hidden: true })).toBeDisabled()
  );
  fireEvent.click(screen.getByRole('button', { name: 'NoteDiscardEdits' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'NotePreviousVersion', hidden: true })).toBeEnabled()
  );
  fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
  fireEvent.click(await screen.findByRole('button', { name: 'NoteSaveNote' }));
  await screen.findByRole('alert');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'NotePreviousVersion', hidden: true })).toBeDisabled()
  );
  fireEvent.click(screen.getByRole('button', { name: 'LibraryRefresh' }));
  fireEvent.click(await screen.findByRole('button', { name: 'NoteReviewedHistory' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'NotePreviousVersion', hidden: true })).toBeEnabled()
  );
});

test('labels the newest saved version Latest even when another version is active', ({ expect }) => {
  mount(
    { render, rpcHandlersTransport },
    <VersionedNote
      value={{
        ...message,
        activeVersionId: message.versions[0]!.id,
        versions: [...message.versions].reverse()
      }}
    />
  );
  expect(screen.getByText('1', { selector: '[role="status"]' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'NoteNextVersion' }));
  expect(screen.getByText('NoteVersionLatest')).toBeVisible();
  expect(screen.getByRole('button', { name: 'NoteUseVersion' })).toBeEnabled();
  expect(noteWorkspaceQueries.activateVersion).not.toHaveBeenCalled();
});

test('retains the same action controls while browsing saved versions', ({ expect }) => {
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  const edit = screen.getByRole('button', { name: 'NoteEditNote' });
  const improve = screen.getByRole('button', { name: 'NoteImprove', hidden: true });
  const activate = screen.getByRole('button', { name: 'NoteUseVersion' });

  expect(activate).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'NotePreviousVersion' }));
  expect(screen.getByRole('button', { name: 'NoteEditNote' })).toBe(edit);
  expect(screen.getByRole('button', { name: 'NoteImprove', hidden: true })).toBe(improve);
  expect(screen.getByRole('button', { name: 'NoteUseVersion' })).toBe(activate);
  expect(edit).toBeDisabled();
  expect(improve).toBeDisabled();
  expect(activate).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'NoteNextVersion' }));
  expect(edit).toBeEnabled();
  expect(improve).toBeEnabled();
  expect(activate).toBeDisabled();
});

test('protects an open edit from other toolbar actions', async ({ expect }) => {
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'NoteImprove', hidden: true })).toBeDisabled()
  );
  expect(screen.getByRole('button', { name: 'NoteCustomTransform', hidden: true })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'NoteDiscardEdits' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'NoteImprove', hidden: true })).toBeEnabled()
  );
});

test('keeps a paused edit across remount and other actions until it is saved or discarded', async ({
  expect
}) => {
  const first = mount({ render, rpcHandlersTransport }, <VersionedNote />);

  fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
  fireEvent.click(await screen.findByRole('button', { name: 'NoteMarkdownSource' }));
  const input = await screen.findByRole('textbox', { name: 'NoteEditNote' });

  fireEvent.change(input, { target: { value: 'A correction kept for later' } });
  (input as HTMLTextAreaElement).setSelectionRange(4, 12, 'backward');
  input.closest('.notebook-editor-body')!.scrollTop = 180;
  fireEvent.click(screen.getByRole('button', { name: 'NoteBackToNotebook' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(noteWorkspaceQueries.editNote).not.toHaveBeenCalled();
  first.unmount();
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  fireEvent.click(screen.getByRole('button', { name: 'NoteImprove', hidden: true }));
  fireEvent.click(await screen.findByRole('button', { name: 'NoteCancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
  expect(await screen.findByRole('textbox', { name: 'NoteEditNote' })).toHaveValue(
    'A correction kept for later'
  );
  const resumed = screen.getByRole('textbox', { name: 'NoteEditNote' }) as HTMLTextAreaElement;

  await waitFor(() => expect(resumed).toHaveFocus());
  expect(resumed.selectionStart).toBe(4);
  expect(resumed.selectionEnd).toBe(12);
  expect(resumed.selectionDirection).toBe('backward');
  expect(resumed.closest('.notebook-editor-body')!.scrollTop).toBe(180);
  fireEvent.click(screen.getByRole('button', { name: 'NoteDiscardEdits' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
  expect(await screen.findByRole('textbox', { name: 'NoteEditNote' })).toHaveTextContent(
    'Current note'
  );
});

test('preserves a conflicting draft and rebases it only after reviewing the latest saved note', async ({
  expect
}) => {
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
  fireEvent.click(await screen.findByRole('button', { name: 'NoteMarkdownSource' }));
  fireEvent.change(await screen.findByRole('textbox', { name: 'NoteEditNote' }), {
    target: { value: 'My retained correction' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'NoteBackToNotebook' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  rpc.message.mockResolvedValue({ ...message, activeVersionId: message.versions[0]!.id });
  fireEvent.click(screen.getByRole('button', { name: 'NoteContinueEditing' }));
  fireEvent.click(await screen.findByRole('button', { name: 'NoteSaveNote' }));
  await screen.findByRole('alert');
  expect(noteWorkspaceQueries.editNote).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'LibraryRefresh' }));
  fireEvent.click(await screen.findByRole('button', { name: 'NoteEditLatest' }));
  expect(screen.getByRole('textbox', { name: 'NoteEditNote' })).toHaveValue(
    'My retained correction'
  );
  expect(noteWorkspaceQueries.editNote).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'NoteSaveNote' }));
  await waitFor(() =>
    expect(noteWorkspaceQueries.editNote).toHaveBeenCalledWith({
      messageId: message.id,
      text: 'My retained correction'
    })
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByRole('button', { name: 'NoteContinueEditing' })).toBeNull();
});

test('keeps the rich editor selection when returning to the notebook and resuming', async ({
  expect
}) => {
  const first = mount(
    { render, rpcHandlersTransport },
    <VersionedNote value={{ ...message, format: 'document' }} />
  );

  fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
  const editor = await screen.findByRole('textbox', { name: 'NoteEditNote' });

  await waitFor(() => expect(editor).toHaveFocus());
  const text = editor.querySelector('p')!.firstChild!;
  const range = document.createRange();

  range.setStart(text, 3);
  range.setEnd(text, 7);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  fireEvent.click(screen.getByRole('button', { name: 'NoteBackToNotebook' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'NoteContinueEditing' }));
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'NoteEditNote' })).toHaveFocus());
  expect(window.getSelection()!.anchorNode).toBe(
    screen.getByRole('textbox', { name: 'NoteEditNote' }).querySelector('p')!.firstChild
  );
  expect(window.getSelection()!.anchorOffset).toBe(3);
  expect(window.getSelection()!.focusOffset).toBe(7);
  fireEvent.click(screen.getByRole('button', { name: 'NoteBackToNotebook' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(messageActionDraft(id, message.id).get().pausedEdit?.position?.rich).toEqual({
    kind: 'text',
    anchor: 4,
    head: 8
  });
  first.unmount();
  mount(
    { render, rpcHandlersTransport },
    <VersionedNote value={{ ...message, format: 'document' }} />
  );
  fireEvent.click(screen.getByRole('button', { name: 'NoteContinueEditing' }));
  const resumed = await screen.findByRole('textbox', { name: 'NoteEditNote' });

  await waitFor(() => expect(resumed).toHaveFocus());
  expect(window.getSelection()!.anchorNode).toBe(resumed.querySelector('p')!.firstChild);
  expect(window.getSelection()!.anchorOffset).toBe(3);
  expect(window.getSelection()!.focusOffset).toBe(7);
});

test('opens deliberate editing in a dialog while keeping the saved note in the notebook', async ({
  expect
}) => {
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
  expect(await screen.findByRole('dialog', { name: 'NoteEditNote' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'NoteEditNote' })).toHaveTextContent('Current note');
  fireEvent.click(screen.getByRole('button', { name: 'NoteDiscardEdits' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(noteWorkspaceQueries.editNote).not.toHaveBeenCalled();
});

test('opens note actions on right click and edits the exact selected note', async ({ expect }) => {
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  fireEvent.contextMenu(screen.getByText('Current note'), {
    button: 2,
    clientX: 80,
    clientY: 80
  });
  await userEvent.setup().click(await screen.findByRole('menuitem', { name: 'NoteEditNote' }));
  expect(await screen.findByRole('dialog')).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'NoteEditNote' })).toHaveTextContent('Current note');
  expect(noteWorkspaceQueries.editNote).not.toHaveBeenCalled();
});

test('restricts historical note context actions to activating the selected version', async ({
  expect
}) => {
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  fireEvent.click(screen.getByRole('button', { name: 'NotePreviousVersion' }));
  fireEvent.contextMenu(screen.getByText('Historical note'), {
    button: 2,
    clientX: 80,
    clientY: 80
  });
  expect(await screen.findByRole('menuitem', { name: 'NoteImprove' })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  expect(screen.getByRole('menuitem', { name: 'NoteEditNote' })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await userEvent.setup().click(screen.getByRole('menuitem', { name: 'NoteUseVersion' }));
  expect(await screen.findByRole('dialog')).toBeVisible();
  expect(screen.getByRole('dialog')).toHaveTextContent('Historical note');
  expect(noteWorkspaceQueries.activateVersion).not.toHaveBeenCalled();
});

test('keeps pending assistant message context actions disabled and hides note editing', async ({
  expect
}) => {
  const pending = {
    ...message,
    role: 'assistant' as const,
    versions: message.versions.map((version) => ({ ...version, status: 'pending' as const }))
  };

  mount({ render, rpcHandlersTransport }, <VersionedNote value={pending} />);
  fireEvent.contextMenu(screen.getByText('Current note'), {
    button: 2,
    clientX: 80,
    clientY: 80
  });
  expect(await screen.findByRole('menuitem', { name: 'NoteImprove' })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  expect(screen.queryByRole('menuitem', { name: 'NoteEditNote' })).toBeNull();
});

test('keeps raw note deletion in both the toolbar and right-click menu', async ({ expect }) => {
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  expect(screen.getByRole('button', { name: 'NoteDeleteItem' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'NoteDeleteVersion' })).toBeVisible();
  fireEvent.contextMenu(screen.getByText('Current note'), {
    button: 2,
    clientX: 80,
    clientY: 80
  });
  expect(await screen.findByRole('menuitem', { name: 'NoteDeleteItem' })).toBeVisible();
  await userEvent.setup().click(screen.getByRole('menuitem', { name: 'NoteDeleteVersion' }));
  const dialog = await screen.findByRole('alertdialog');

  expect(within(dialog).getByText('NoteDeleteVersionHelp')).toBeVisible();
  await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'NoteDeleteItem' })).toBeVisible();
});

test('archives the exact note membership independently of permanent deletion', async ({
  expect
}) => {
  rpc.archive.mockResolvedValue(undefined);
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  fireEvent.contextMenu(screen.getByText('Current note'), {
    button: 2,
    clientX: 80,
    clientY: 80
  });
  await userEvent.setup().click(await screen.findByRole('menuitem', { name: 'NoteArchive' }));
  await waitFor(() =>
    expect(rpc.archive).toHaveBeenCalledExactlyOnceWith({
      noteId: id,
      target: { kind: 'message', id: message.id },
      archived: true
    })
  );
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('converts the selected active message version directly from its toolbar', async ({
  expect
}) => {
  rpc.convert.mockResolvedValue({
    requestId: 'converted',
    noteId: id,
    messageId: message.id,
    versionId: 99n
  });
  mount({ render, rpcHandlersTransport }, actions());
  fireEvent.click(await screen.findByRole('button', { name: 'NoteConvertText' }));
  await waitFor(() =>
    expect(rpc.convert).toHaveBeenCalledWith({
      messageId: message.id,
      expectedActiveVersionId: message.activeVersionId,
      strategyId: 'chatgpt'
    })
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('retries the original conversion payload after viewing another version', async ({
  expect
}) => {
  rpc.convert
    .mockRejectedValueOnce(new StudyError('transient', 'Unconfirmed'))
    .mockResolvedValueOnce({
      requestId: 'converted',
      noteId: id,
      messageId: message.id,
      versionId: 99n
    });
  const view = mount({ render, rpcHandlersTransport }, actions());

  fireEvent.click(await screen.findByRole('button', { name: 'NoteConvertText' }));
  await screen.findByRole('button', { name: 'Retry' });
  view.rerender(
    <CanvasProvider rpcHandlersTransport={rpcHandlersTransport}>
      {actions(message.versions[0].id)}
    </CanvasProvider>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(rpc.convert).toHaveBeenCalledTimes(2));
  expect(rpc.convert.mock.calls[1][0]).toEqual(rpc.convert.mock.calls[0][0]);
});

test('identifies the conversion icon on hover', async ({ expect }) => {
  const user = userEvent.setup();

  mount({ render, rpcHandlersTransport }, <TooltipProvider delay={0}>{actions()}</TooltipProvider>);
  await user.hover(await screen.findByRole('button', { name: 'NoteConvertText' }));
  expect(await screen.findByRole('tooltip')).toHaveTextContent('NoteConvertText');
});

test('ignores the save shortcut during IME composition and saves after confirmation', async ({
  expect
}) => {
  mount({ render, rpcHandlersTransport }, <VersionedNote />);
  fireEvent.click(screen.getByRole('button', { name: 'NoteEditNote' }));
  fireEvent.click(await screen.findByRole('button', { name: 'NoteMarkdownSource' }));
  const editor = await screen.findByRole('textbox', { name: 'NoteEditNote' });

  fireEvent.change(editor, { target: { value: 'Confirmed 日本語' } });
  fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true, isComposing: true });
  expect(editor).toBeEnabled();
  expect(noteWorkspaceQueries.editNote).not.toHaveBeenCalled();
  expect(editor).toBeVisible();
  fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true, isComposing: false });
  await waitFor(() =>
    expect(noteWorkspaceQueries.editNote).toHaveBeenCalledWith({
      messageId: message.id,
      text: 'Confirmed 日本語'
    })
  );
});
