import { CopyIcon } from '@study/icons';
import type { ChatMessage as NoteMessage } from '@study/server/api';
import {
  Assistant,
  CodeBlockCopyButton,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuTrigger,
  RichNoteContent
} from '@study/ui';

import { useCopyAction } from '#client/features/document-presentation/index.ts';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { AssistantReply } from './reply';
import { AssistantCreatedPages, AssistantToolActivity } from './tool-activity';

const roleLabels = { user: 'NoteContextYou', assistant: 'Assistant' } as const;

/** Final replies use the same safe Markdown/math renderer as streamed replies. */
export function AssistantMessage({
  message,
  requestId
}: {
  message: NoteMessage;
  requestId?: string;
}) {
  const { t } = useI18n();
  const copy = useCopyAction();
  const text = copyableText(message);

  return (
    <ContextMenu disabled={!text}>
      <ContextMenuTrigger
        render={
          <Assistant.Message data-role={message.role} aria-label={t(roleLabels[message.role])} />
        }
        onContextMenu={deferContextMenu}
      >
        {message.role === 'assistant' ? (
          <AssistantReplyMessage message={message} requestId={requestId} text={text} />
        ) : (
          <Assistant.UserBubble>{text ?? ''}</Assistant.UserBubble>
        )}
      </ContextMenuTrigger>
      <ContextMenuPopup>
        <ContextMenuItem onClick={() => text && copy(text)}>
          <CopyIcon aria-hidden="true" />
          {t('CopyText')}
        </ContextMenuItem>
      </ContextMenuPopup>
    </ContextMenu>
  );
}

/** A message's text once it is final, and so worth copying. */
function copyableText(message: NoteMessage) {
  const version = message.versions.find((version) => version.id === message.activeVersionId);

  if (message.role === 'user' || version?.status === 'complete') return version?.text || undefined;

  return undefined;
}

function AssistantReplyMessage({
  message,
  requestId,
  text
}: {
  message: NoteMessage;
  requestId?: string;
  text: string | undefined;
}) {
  const { t } = useI18n();

  return (
    <>
      <Assistant.Reply>
        <AssistantToolActivity message={message} />
        <AssistantBody message={message} requestId={requestId} />
        <AssistantCreatedPages message={message} />
      </Assistant.Reply>
      {text && (
        <Assistant.MessageActions>
          <CodeBlockCopyButton
            value={text}
            copyLabel={t('CopyText')}
            copiedLabel={t('MaterialCopied')}
          />
        </Assistant.MessageActions>
      )}
    </>
  );
}

function AssistantBody({ message, requestId }: { message: NoteMessage; requestId?: string }) {
  const { t } = useI18n();
  const version = message.versions.find((version) => version.id === message.activeVersionId);

  if (version?.status === 'complete') return <RichNoteContent value={version.text} />;

  return requestId ? (
    <AssistantReply requestId={requestId} messageId={message.id} />
  ) : (
    <Assistant.Thinking label={t('AssistantThinking')} />
  );
}
