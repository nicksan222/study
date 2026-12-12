import type { ChatMessage as NoteMessage } from '@study/server/api';
import { Assistant, CodeBlockCopyButton, RichNoteContent } from '@study/ui';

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
  const version = message.versions.find((version) => version.id === message.activeVersionId);

  return (
    <Assistant.Message data-role={message.role} aria-label={t(roleLabels[message.role])}>
      {message.role === 'assistant' ? (
        <Assistant.Reply>
          <AssistantToolActivity message={message} />
          <AssistantBody message={message} requestId={requestId} />
          <AssistantCreatedPages message={message} />
        </Assistant.Reply>
      ) : (
        <Assistant.UserBubble>{version?.text ?? ''}</Assistant.UserBubble>
      )}
      {message.role === 'assistant' && version?.status === 'complete' && version.text && (
        <Assistant.MessageActions>
          <CodeBlockCopyButton
            value={version.text}
            copyLabel={t('CopyText')}
            copiedLabel={t('MaterialCopied')}
          />
        </Assistant.MessageActions>
      )}
    </Assistant.Message>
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
