import { defaultWorkspacePreferences } from '@study/contracts';
import { rpcTestTransport } from '@study/contracts/react/testing';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { AssistantProvider } from './note.tsx';
import { AssistantSidebarChats } from './sidebar-chats.tsx';

const en = catalogs.english;

const chat = {
  id: 7n,
  projectIds: [],
  title: 'Mitosis',
  titleSource: 'user',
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
    page: { items: [chat], next: 3n },
    query: 'meiosis',
    shown: { message: en.SearchNoResults, older: true }
  }
]) {
  test.unit.stable(`the chat list ${name}`, async ({ render, screen, expect }) => {
    const handlers: Record<string, () => Promise<unknown>> = {
      'notes.assistantChats': async () => page,
      'settings.workspacePreferences': async () => defaultWorkspacePreferences
    };
    const fixture = rpcTestTransport(async (tag) => {
      const handler = handlers[tag];

      if (!handler) throw new Error(`Unexpected endpoint ${tag}`);

      return handler();
    });

    render(
      <AssistantProvider>
        <AssistantSidebarChats query={query} />
      </AssistantProvider>,
      { wrapper: fixture.wrapper }
    );

    expect(await screen.findByText(shown.message)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: en.AssistantOlderChats }) !== null).toBe(
      shown.older
    );
  });
}
