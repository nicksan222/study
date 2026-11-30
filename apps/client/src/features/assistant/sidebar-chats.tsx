import { AssistantMessageIcon } from '@study/icons';
import { age } from '@study/localization';
import { Button, ErrorState, Loading, RetryButton, Sidebar, useNowMinute } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';
import { useWorkspacePreferences } from '#client/lib/study-client/workspace-preferences.queries.ts';
import { useNarrowLayout } from '#client/lib/viewport.ts';

import { useAssistantChats } from './assistant.queries';
import { useAssistantSelection } from './note';

/**
 * Saved chats, newest first; choosing one opens it in the assistant workspace. On a phone the
 * list sits in the navigation drawer, which `onChosen` closes to reveal the chat.
 */
export function AssistantSidebarChats({
  query = '',
  onChosen
}: {
  query?: string;
  onChosen?: () => void;
}) {
  const { t, locale, date } = useI18n();
  const narrow = useNarrowLayout();
  const now = useNowMinute();
  const preferences = useWorkspacePreferences();
  const { selectedId, select } = useAssistantSelection();
  const chats = useAssistantChats(true);
  const needle = query.trim().toLocaleLowerCase();
  const items = (chats.data?.pages.flatMap((page) => page.items) ?? []).filter((chat) =>
    (chat.title || t('AssistantNewChat')).toLocaleLowerCase().includes(needle)
  );

  return (
    <Sidebar.Items aria-label={t('AssistantChats')}>
      {chats.isPending && <Loading layout="sidebar" label={t('AssistantLoading')} />}
      {chats.isError && (
        <ErrorState
          layout="sidebar"
          title={t('AssistantLoadFailed')}
          action={
            <RetryButton
              variant="ghost-muted"
              onClick={() => void chats.refetch()}
              label={t('Retry')}
            />
          }
        />
      )}
      {items.map((chat) => {
        const title = chat.title || t('AssistantNewChat');

        return (
          <Sidebar.Item
            key={String(chat.id)}
            layout={preferences.sidebarDensity === 'compact' ? 'compact' : 'detailed'}
            label={title}
            title={title}
            icon={<AssistantMessageIcon aria-hidden="true" />}
            context={t('AssistantChatKind')}
            description={chat.preview ?? undefined}
            timestamp={
              <time
                dateTime={new Date(Number(chat.updatedAt) * 1000).toISOString()}
                title={date(chat.updatedAt)}
              >
                {preferences.sidebarTimeFormat === 'absolute'
                  ? date(chat.updatedAt)
                  : age(locale, now - Number(chat.updatedAt))}
              </time>
            }
            aria-current={selectedId === chat.id ? 'page' : undefined}
            onClick={() => {
              select(chat.id);

              if (narrow) onChosen?.();
            }}
          />
        );
      })}
      {chats.isSuccess && items.length === 0 && (
        <Sidebar.Message>{t(needle ? 'SearchNoResults' : 'AssistantNoChats')}</Sidebar.Message>
      )}
      {chats.hasNextPage && (
        <Button
          size="sm"
          variant="ghost"
          disabled={chats.isFetchingNextPage}
          onClick={chats.fetchNextPage}
        >
          {t('AssistantOlderChats')}
        </Button>
      )}
    </Sidebar.Items>
  );
}
