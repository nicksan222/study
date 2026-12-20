import {
  AddIcon,
  BookIcon,
  DeleteIcon,
  OpenIcon,
  PageIcon,
  RenameIcon,
  SettingsIcon
} from '@study/icons';
import type { ChatMessage, Project } from '@study/server/api';
import { Assistant, ErrorState } from '@study/ui';
import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { RenameChatDialog } from './rename-chat-dialog';
import type { DeleteDialog } from './rename-chat-dialog';
import { toolContext } from './tool-details';
import type { ContextItem } from './tool-details';
import type { useAssistant } from './use-assistant';
import { useToolActivity } from './use-tool-activity';

type Model = Pick<ReturnType<typeof useAssistant>, 'createChat' | 'newChat' | 'note' | 'messages'>;

/**
 * Chat-level actions and the chat's context: its subject, then the pages its replies read and
 * the settings they changed, each opening where it lives.
 */
export function AssistantDetails({
  model,
  subject,
  deleteDialog: DeleteChatDialog
}: {
  model: Model;
  subject?: Project;
  deleteDialog: DeleteDialog;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'rename' | 'delete'>();
  const chat = model.note.data;
  const context = useChatContext(model.messages);

  return (
    <>
      <Assistant.Details>
        <Assistant.DetailsItem
          icon={<AddIcon aria-hidden="true" />}
          disabled={model.createChat.isPending}
          onClick={model.newChat}
        >
          {t('AssistantNewChat')}
        </Assistant.DetailsItem>
        <Assistant.DetailsItem
          icon={<RenameIcon aria-hidden="true" />}
          disabled={!chat}
          onClick={() => setDialog('rename')}
        >
          {t('AssistantRenameChat')}
        </Assistant.DetailsItem>
        {(subject || context.items.length > 0) && (
          <Assistant.DetailsCaption>{t('AssistantContext')}</Assistant.DetailsCaption>
        )}
        {subject && (
          <Assistant.DetailsItem
            icon={<BookIcon aria-hidden="true" />}
            onClick={() =>
              void navigate({ to: '/projects', search: { project: String(subject.id) } })
            }
          >
            {subject.name}
          </Assistant.DetailsItem>
        )}
        {context.items.map((item) => (
          <Assistant.DetailsItem
            key={item.key}
            icon={
              item.kind === 'page' ? (
                <PageIcon aria-hidden="true" />
              ) : (
                <SettingsIcon aria-hidden="true" />
              )
            }
            trailing={<OpenIcon aria-hidden="true" />}
            onClick={() =>
              void (item.kind === 'page'
                ? navigate({ to: '/practice/study-notes/$pageId', params: { pageId: item.id } })
                : navigate({ to: '/settings' }))
            }
          >
            {item.kind === 'page' ? item.title : t(item.label)}
          </Assistant.DetailsItem>
        ))}
        {context.sources}
        <Assistant.DetailsGroup>
          <Assistant.DetailsItem
            icon={<DeleteIcon aria-hidden="true" />}
            disabled={!chat}
            onClick={() => setDialog('delete')}
          >
            {t('AssistantDeleteChat')}
          </Assistant.DetailsItem>
        </Assistant.DetailsGroup>
      </Assistant.Details>
      {model.createChat.isError && (
        <ErrorState layout="inline" title={t('AssistantActionFailed')} />
      )}
      {chat && (
        <RenameChatDialog
          chat={chat}
          open={dialog === 'rename'}
          onOpenChange={(open) => setDialog(open ? 'rename' : undefined)}
        />
      )}
      {chat && (
        <DeleteChatDialog
          id={chat.id}
          open={dialog === 'delete'}
          onOpenChange={(open) => setDialog(open ? 'delete' : undefined)}
        />
      )}
    </>
  );
}

/** Collects the context of every reply, first use first, without repeating an item. */
function useChatContext(messages: readonly ChatMessage[]) {
  const [found, setFound] = useState<ReadonlyMap<string, readonly ContextItem[]>>(new Map());
  const report = useCallback((id: string, items: readonly ContextItem[]) => {
    setFound((current) =>
      sameItems(current.get(id), items) ? current : new Map(current).set(id, items)
    );
  }, []);
  const replies = messages.filter((message) => message.role === 'assistant');
  const items = [
    ...new Map(
      replies
        .flatMap((message) => found.get(String(message.id)) ?? [])
        .map((item) => [item.key, item])
    ).values()
  ];

  return {
    items,
    sources: replies.map((message) => (
      <ReplyContext key={String(message.id)} message={message} onItems={report} />
    ))
  };
}

/** Reads one reply's calls and reports what they drew on; renders nothing itself. */
function ReplyContext({
  message,
  onItems
}: {
  message: ChatMessage;
  onItems: (id: string, items: readonly ContextItem[]) => void;
}) {
  const { tools } = useToolActivity(message);
  const items = tools.flatMap((tool) => toolContext(tool) ?? []);

  // Reporting unchanged items keeps the collected state as it is, so this settles after one pass.
  useEffect(() => onItems(String(message.id), items), [message.id, onItems, items]);

  return null;
}

function sameItems(a: readonly ContextItem[] | undefined, b: readonly ContextItem[]) {
  return (
    a?.length === b.length &&
    a.every((item, index) => {
      const other = b[index]!;

      return (
        item.key === other.key &&
        (item.kind !== 'page' || item.title === (other as typeof item).title)
      );
    })
  );
}
