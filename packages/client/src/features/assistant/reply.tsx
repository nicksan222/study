import type { ChatMessage, ErrorKind, MessageId } from '@study/server/api';
import { Assistant, RetryButton, RichNoteContent } from '@study/ui';

import {
  AiFailureActions,
  aiFailures,
  AiSettingsButton,
  providerRefusal
} from '#client/lib/ai-failure.tsx';
import { configurationWaits } from '#client/lib/configuration-wait.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { useAssistantReply } from './assistant.queries';
import { useReply, useResend } from './use-reply';

const causes: Partial<Record<ErrorKind, (typeof aiFailures)[keyof typeof aiFailures]>> = aiFailures;

type ReplyModel = ReturnType<typeof useReply>;

/** A reply that is not committed yet: its live preview, or why it has none. */
export function AssistantReply({ message }: { message: ChatMessage }) {
  const { t } = useI18n();
  const provenance = useAssistantReply(message);

  if (provenance.data?.state === 'available')
    return <RequestedReply requestId={provenance.data.requestId} messageId={message.id} />;

  if (provenance.data)
    return <ReplyFailure messageId={message.id} title={t('AssistantReplyFailed')} />;

  if (provenance.isError)
    return (
      <ReplyUnreadable loading={provenance.isFetching} retry={() => void provenance.refetch()} />
    );

  return <Assistant.Thinking label={t('AssistantThinking')} />;
}

/** Live previews never replace committed messages; reconnects resume the durable progress snapshot. */
function RequestedReply({ requestId, messageId }: { requestId: string; messageId: MessageId }) {
  const model = useReply(requestId);

  return (
    <>
      <ReplyText model={model} />
      <ReplyOutcome model={model} messageId={messageId} />
    </>
  );
}

function ReplyText({ model }: { model: ReplyModel }) {
  const { t } = useI18n();

  if (model.run?.text)
    return <RichNoteContent value={model.run.text} streaming={model.run.status === 'running'} />;

  if (model.outcome || model.unreadable) return null;

  return (
    <Assistant.Thinking label={t(model.compacting ? 'AssistantCompacting' : 'AssistantThinking')} />
  );
}

function ReplyOutcome({ model, messageId }: { model: ReplyModel; messageId: MessageId }) {
  const { t } = useI18n();
  const { outcome } = model;

  if (model.unreadable) return <ReplyUnreadable loading={model.reading} retry={model.read} />;

  if (!outcome) return null;

  if (outcome.state === 'parked')
    return (
      <Assistant.Failure
        tone="waiting"
        title={t('AssistantSetupTitle')}
        description={`${t(configurationWaits[outcome.reason])} ${t('AssistantSetupDescription')}`}
        actions={<AiSettingsButton variant="default" />}
      />
    );

  if (outcome.state === 'stopped')
    return <ReplyFailure messageId={messageId} title={t('AssistantStopped')} stopped />;

  return (
    <ReplyFailure messageId={messageId} title={t('AssistantReplyFailed')} kind={outcome.kind} />
  );
}

function ReplyUnreadable({ loading, retry }: { loading: boolean; retry: () => void }) {
  const { t } = useI18n();

  return (
    <Assistant.Failure
      title={t('AssistantReplyUnreadable')}
      actions={
        <RetryButton
          size="sm"
          variant="outline"
          label={t('Retry')}
          disabled={loading}
          onClick={retry}
        />
      }
    />
  );
}

/** A reply that ended without an answer. A refused resend replaces the cause it reports. */
function ReplyFailure({
  messageId,
  title,
  kind,
  stopped = false
}: {
  messageId: MessageId;
  title: string;
  kind?: ErrorKind | null;
  stopped?: boolean;
}) {
  const { t } = useI18n();
  const resend = useResend(messageId);
  const shown = resend.error ? providerRefusal(resend.error) : kind;
  const cause = shown && causes[shown];
  const kept = stopped ? undefined : t('AssistantReplyFailedDescription');
  const retry = {
    label: t('AssistantSendAgain'),
    disabled: resend.disabled,
    onClick: resend.send
  };

  return (
    <Assistant.Failure
      title={title}
      description={
        cause
          ? `${t(cause)} ${t('AssistantMessageKept')}`
          : resend.error
            ? t('AssistantActionFailed')
            : kept
      }
      actions={
        stopped && !shown ? (
          <RetryButton size="sm" variant="outline" {...retry} />
        ) : (
          <AiFailureActions kind={shown} retry={retry} />
        )
      }
    />
  );
}
