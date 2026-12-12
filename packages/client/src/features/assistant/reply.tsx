import { RetryIcon } from '@study/icons';
import type { MessageId } from '@study/server/api';
import { Assistant, Button, ErrorState, RichNoteContent } from '@study/ui';
import { Link } from '@tanstack/react-router';

import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { useReply } from './use-reply';

type ReplyModel = ReturnType<typeof useReply>;

const failureCopy = {
  setup: { title: 'AssistantSetupTitle', description: 'AssistantSetupDescription' },
  provider: { title: 'AssistantReplyFailed', description: 'AssistantProviderFailedDescription' },
  reply: { title: 'AssistantReplyFailed', description: 'AssistantReplyFailedDescription' }
} as const;

/** Live previews never replace committed messages; reconnects resume the durable progress snapshot. */
export function AssistantReply({
  requestId,
  messageId
}: {
  requestId: string;
  messageId: MessageId;
}) {
  const model = useReply(requestId, messageId);
  const { t } = useI18n();

  return (
    <>
      <ReplyText model={model} />
      <ReplyFailure model={model} />
      {model.failed && <AiReadinessNotice state={model.readiness} />}
      {model.actionError && <ErrorState layout="inline" title={t('AssistantActionFailed')} />}
    </>
  );
}

function ReplyText({ model }: { model: ReplyModel }) {
  const { t } = useI18n();

  if (model.run?.text)
    return <RichNoteContent value={model.run.text} streaming={model.run.status === 'running'} />;

  if (model.failed) return null;

  return (
    <Assistant.Thinking label={t(model.compacting ? 'AssistantCompacting' : 'AssistantThinking')} />
  );
}

function ReplyFailure({ model }: { model: ReplyModel }) {
  const { t } = useI18n();

  if (!model.failed) return null;

  const send = (
    <Button
      size="sm"
      variant={model.stopped || model.failure !== 'setup' ? 'outline' : 'ghost'}
      disabled={model.retrying || model.readiness !== 'ready'}
      onClick={model.retry}
    >
      <RetryIcon size={14} aria-hidden="true" />
      {t('AssistantSendAgain')}
    </Button>
  );

  if (model.stopped) return <Assistant.Failure title={t('AssistantStopped')} actions={send} />;

  const copy = failureCopy[model.failure];

  return (
    <Assistant.Failure
      title={t(copy.title)}
      description={t(model.waiting ? 'AssistantSetupWaitingDescription' : copy.description)}
      actions={
        model.failure === 'setup' ? (
          <>
            <Button size="sm" variant="outline" render={<Link to="/settings" />}>
              {t('AssistantOpenSettings')}
            </Button>
            {!model.waiting && send}
          </>
        ) : (
          send
        )
      }
    />
  );
}
