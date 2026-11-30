import type { NoteId } from '@study/contracts';
import { defaultWorkspacePreferences } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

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
  test.unit.stable(`the chat list ${name}`, async ({ rpc, react, expect }) => {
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
