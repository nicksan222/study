import { AssistantMessageIcon, DeleteIcon, OpenIcon, RenameIcon } from '@study/icons';
import { age } from '@study/localization';
import type { NoteId } from '@study/server/api';
import {
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuTrigger,
  ErrorState,
  Loading,
  RetryButton,
  Sidebar,
  useNowMinute
} from '@study/ui';
import { useState } from 'react';
import type { ReactElement } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';
import { useNarrowLayout } from '#client/lib/viewport.ts';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

import { CopySubmenu } from '../note-workspace/copy-submenu';
import { useRegenerateNoteTitle } from '../note-workspace/note-title.queries';
import { RegenerateTitleMenuItem } from '../note-workspace/regenerate-title-menu-item';
import { useAssistantChats } from './assistant.queries';
import { useAssistantSelection } from './note';
import { RenameChatDialog } from './rename-chat-dialog';
import type { DeleteDialog } from './rename-chat-dialog';

/**
 * Saved chats, newest first; choosing one opens it in the assistant workspace. On a phone the
 * list sits in the navigation drawer, which `onChosen` closes to reveal the chat. Each chat's
 * menu deletes it with `deleteDialog`, the notes workspace's dialog, when the host supplies it.
 */
export function AssistantSidebarChats({
  query = '',
  onChosen,
  deleteDialog
}: {
  query?: string;
  onChosen?: () => void;
  deleteDialog?: DeleteDialog;
}) {
  const { t, locale, date } = useI18n();
  const narrow = useNarrowLayout();
  const now = useNowMinute();
  const preferences = useWorkspacePreferences();
  const { selectedId, select } = useAssistantSelection();
  const chats = useAssistantChats();
  const needle = query.trim().toLocaleLowerCase();
  const items = (chats.data?.items ?? []).filter((chat) =>
    (chat.title || t('AssistantNewChat')).toLocaleLowerCase().includes(needle)
  );

  return (
    <Sidebar.Items aria-label={t('AssistantChats')}>
      {chats.isPending && <Loading layout="sidebar" label={t('AssistantLoading')} />}
      {chats.isError && (
        <ErrorState
          layout="sidebar"
          title={t('AssistantChatsLoadFailed')}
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
        const open = () => {
          select(chat.id);

          if (narrow) onChosen?.();
        };

        return (
          <ChatContextMenu
            key={String(chat.id)}
            chat={chat}
            title={title}
            onOpen={open}
            deleteDialog={deleteDialog}
          >
            <Sidebar.Item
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
              onClick={open}
            />
          </ChatContextMenu>
        );
      })}
      {chats.isSuccess && items.length === 0 && (
        <Sidebar.Message>{t(needle ? 'SearchNoResults' : 'AssistantNoChats')}</Sidebar.Message>
      )}
      {!!chats.data?.next && (
        <Button size="sm" variant="ghost" disabled={chats.isFetching} onClick={chats.fetchNextPage}>
          {t('AssistantOlderChats')}
        </Button>
      )}
    </Sidebar.Items>
  );
}

/** A saved chat's actions: open, rename, regenerate the title, copy its title or preview, delete. */
function ChatContextMenu({
  chat,
  title,
  onOpen,
  deleteDialog: DeleteChatDialog,
  children
}: {
  chat: { id: NoteId; title: string; preview?: string | null };
  title: string;
  onOpen: () => void;
  deleteDialog?: DeleteDialog;
  children: ReactElement;
}) {
  const { t } = useI18n();
  const [dialog, setDialog] = useState<'rename' | 'delete'>();
  const regeneration = useRegenerateNoteTitle(chat.id);
  const change = (next: 'rename' | 'delete') => (open: boolean) =>
    setDialog(open ? next : undefined);

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger render={children} />
        <ContextMenuPopup>
          <ContextMenuItem onClick={onOpen}>
            <OpenIcon aria-hidden="true" />
            {t('AssistantOpenChat')}
          </ContextMenuItem>
          <ContextMenuItem onClick={() => setDialog('rename')}>
            <RenameIcon aria-hidden="true" />
            {t('AssistantRenameChat')}
          </ContextMenuItem>
          <RegenerateTitleMenuItem title={regeneration} />
          <CopySubmenu
            choices={[
              { label: 'CopyTitle', value: title },
              { label: 'ContextMenuCopyPreview', value: chat.preview }
            ]}
          />
          {DeleteChatDialog && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem variant="destructive" onClick={() => setDialog('delete')}>
                <DeleteIcon aria-hidden="true" />
                {t('AssistantDeleteChat')}
              </ContextMenuItem>
            </>
          )}
        </ContextMenuPopup>
      </ContextMenu>
      <RenameChatDialog chat={chat} open={dialog === 'rename'} onOpenChange={change('rename')} />
      {DeleteChatDialog && dialog === 'delete' && (
        <DeleteChatDialog id={chat.id} open onOpenChange={change('delete')} />
      )}
    </>
  );
}
