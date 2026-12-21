import { catalogs } from '@study/localization';
import type { NoteId } from '@study/server/api';
import { defaultWorkspacePreferences } from '@study/server/api';
import { fireEvent } from '@testing-library/react';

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
  rpc.given({
    'notes.assistantChats': { items: [chat], next: null },
    'settings.workspacePreferences': defaultWorkspacePreferences
  });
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
