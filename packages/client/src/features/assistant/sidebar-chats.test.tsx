import { catalogs } from '@study/localization';
import type { NoteId } from '@study/server/api';
import { defaultWorkspacePreferences } from '@study/server/api';
import { fireEvent, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { pageTestValues } from '#client/test/page-values.ts';
import { test } from '#client/test/scenarios.tsx';

import { AssistantProvider } from './note.tsx';
import { AssistantSidebarChats } from './sidebar-chats.tsx';

const en = catalogs.english;

const chat = {
  id: 7n as NoteId,
  projectIds: [],
  title: 'Mitosis',
  titleSource: 'user' as const,
  archivedAt: null,
  createdAt: 1n,
  updatedAt: 1n,
  preview: null
};

for (const { name, page, query, shown } of [
  {
    name: 'says there are no chats yet',
    page: { items: [], next: null },
    query: '',
    shown: { message: en.AssistantNoChats, older: false }
  },
  {
    name: 'keeps older chats reachable when the loaded chats do not match',
    page: { items: [chat], next: 3n as NoteId },
    query: 'meiosis',
    shown: { message: en.SearchNoResults, older: true }
  }
]) {
  test(`the chat list ${name}`, async ({ rpc, react, expect }) => {
    rpc.given({
      'notes.assistantChats': page,
      'settings.workspacePreferences': defaultWorkspacePreferences
    });
    const { screen } = react;

    react.render(
      <AssistantProvider>
        <AssistantSidebarChats query={query} />
      </AssistantProvider>
    );

    expect(await screen.findByText(shown.message)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: en.AssistantOlderChats }) !== null).toBe(
      shown.older
    );
  });
}

test('a chat row menu offers opening and copying, renames and deletes the chat', async ({
  rpc,
  react,
  expect
}) => {
  rpc.given({ ...pageTestValues(), 'notes.assistantChats': { items: [chat], next: null } });
  const { screen } = react;

  react.render(
    <AssistantProvider>
      <AssistantSidebarChats
        query=""
        deleteDialog={({ id, open }) => (open ? <p>{`delete ${id}`}</p> : null)}
      />
    </AssistantProvider>
  );

  const row = await screen.findByText(chat.title);

  fireEvent.contextMenu(row);
  expect(await screen.findByRole('menuitem', { name: en.AssistantOpenChat })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('menuitem', { name: en.Copy }));
  expect(await screen.findByRole('menuitem', { name: en.CopyTitle })).toBeEnabled();
  expect(screen.getByRole('menuitem', { name: en.ContextMenuCopyPreview })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('menuitem', { name: en.AssistantDeleteChat }));
  expect(await screen.findByText(`delete ${chat.id}`)).toBeInTheDocument();

  fireEvent.contextMenu(row);
  fireEvent.click(await screen.findByRole('menuitem', { name: en.AssistantRenameChat }));
  expect(await screen.findByRole('dialog', { name: en.AssistantRenameChat })).toBeInTheDocument();
});

test('a chat row menu regenerates the title without opening the chat', async ({
  rpc,
  react,
  expect
}) => {
  const request = vi.fn((_input: { noteId: bigint }) => ({
    noteId: chat.id,
    requestId: 'title-request'
  }));

  rpc.given({
    ...pageTestValues(),
    'auth.status': { signedIn: true, email: null, sharing: true },
    'notes.assistantChats': { items: [chat], next: null }
  });
  rpc.handle({ 'notes.requestTitle': request });
  const { screen } = react;

  react.render(
    <AssistantProvider>
      <AssistantSidebarChats query="" />
    </AssistantProvider>
  );

  const row = await screen.findByRole('button', { name: new RegExp(chat.title) });

  fireEvent.contextMenu(row);
  const item = await screen.findByRole('menuitem', { name: en.RegenerateTitle });

  await waitFor(() => expect(item).not.toHaveAttribute('aria-disabled', 'true'));
  fireEvent.click(item);
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ noteId: chat.id }));
  expect(row).not.toHaveAttribute('aria-current');
});
