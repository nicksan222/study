import { catalogs } from '@study/localization';
import { chatMessageSchema } from '@study/server/api';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi, test } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';

import { MessageDeletion } from './message-deletion';

const en = catalogs.english;

const message = chatMessageSchema.parse({
  id: 41n,
  noteId: 7n,
  role: 'user',
  format: 'text',
  description: null,
  threadRoot: null,
  replyTo: null,
  activeVersionId: 43n,
  recordingId: null,
  recordingMs: null,
  recordedIn: null,
  captureKey: null,
  createdAt: 1n,
  versions: [42n, 43n].map((id, index) => ({
    id,
    number: BigInt(index + 1),
    origin: 'typed',
    status: 'complete',
    text: 'Note ' + id,
    basedOn: null,
    instruction: null,
    createdAt: 1n
  })),
  parts: [],
  citations: []
});

let fixture: ReturnType<ClientTestContext['rpcHandlersTransport']>;

test.afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function mount({ render }: Pick<ClientTestContext, 'render'>, item = message) {
  render(<MessageDeletion message={item} versionId={item.versions[0]!.id} />, {
    wrapper: fixture.wrapper
  });
}

test('confirms only the displayed revision and keeps item deletion separate', async ({
  expect
}) => {
  const removeVersion = vi.fn().mockResolvedValue({ ...message, versions: [message.versions[1]!] });
  const removeItem = vi.fn().mockResolvedValue(true);

  fixture = rpcHandlersTransport({
    'notes.deleteMessageVersion': removeVersion,
    'notes.deleteMessage': removeItem
  });
  mount({ render });
  const user = userEvent.setup();

  await user.click(screen.getByRole('button', { name: en.NoteDeleteVersion }));
  const dialog = await screen.findByRole('alertdialog');

  expect(removeVersion).not.toHaveBeenCalled();
  expect(within(dialog).getByText(en.NoteDeleteVersionHelp)).toBeVisible();
  await user.type(within(dialog).getByRole('textbox'), en.DeleteConfirmationWord);
  await user.click(within(dialog).getByRole('button', { name: en.NoteDeleteVersion }));
  await waitFor(() =>
    expect(removeVersion).toHaveBeenCalledExactlyOnceWith({
      messageId: message.id,
      versionId: message.versions[0]!.id
    })
  );
  expect(removeItem).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: en.NoteDeleteItem }));
  const entire = await screen.findByRole('alertdialog');

  expect(within(entire).getByText(en.NoteDeleteItemHelp)).toBeVisible();
  await user.click(within(entire).getByRole('button', { name: en.Cancel }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(removeItem).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: en.NoteDeleteItem }));
  const confirmed = await screen.findByRole('alertdialog');

  await user.type(within(confirmed).getByRole('textbox'), en.DeleteConfirmationWord);
  await user.click(within(confirmed).getByRole('button', { name: en.NoteDeleteItem }));
  await waitFor(() => expect(removeItem).toHaveBeenCalledExactlyOnceWith({ id: message.id }));
  expect(removeVersion).toHaveBeenCalledOnce();
});

test('offers only item deletion when no other version can stay active', ({ expect }) => {
  fixture = rpcHandlersTransport({});
  mount({ render }, { ...message, versions: [message.versions[1]!] });

  expect(screen.getByRole('button', { name: en.NoteDeleteItem })).toBeEnabled();
  expect(screen.queryByRole('button', { name: en.NoteDeleteVersion })).not.toBeInTheDocument();
});
