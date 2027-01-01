import { ThinkingIcon, CompletedIcon, ErrorIcon, CancelledIcon, QueuedIcon } from '@study/icons';
import type { ErrorKind, MessageVersion } from '@study/server/api';
import { RetryButton, ErrorState, ExecutionLog, Thinking } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import type { ComponentProps, ReactNode } from 'react';

import { workflowLabel } from '#client/features/agent-progress/index.tsx';
import { AiFailureActions, aiFailures, aiSettingsHelp } from '#client/lib/ai-failure.tsx';
import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { ConfigurationWait } from '#client/lib/configuration-wait.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

/** What a provider failure says; `transient` is left to callers that know if a write was pending. */
export function providerFailure(kind: ErrorKind | null | undefined) {
  return kind && kind in aiFailures ? aiFailures[kind as keyof typeof aiFailures] : undefined;
}

/** A request the learner sent that failed, or whose outcome never arrived. */
export function NoteError({ error, retry }: { error: unknown; retry?: () => void }) {
  const { t } = useI18n();
  const { kind } = toStudyError(error);
  const refusal = kind === 'transient' ? undefined : providerFailure(kind);

  return (
    <ErrorState
      title={t('NoteActionErrorTitle')}
      description={t(refusal ?? (kind === 'invalid_input' ? 'NoteConflict' : 'NoteRequestError'))}
      action={
        refusal ? (
          <AiFailureActions kind={kind} retry={retry && { label: t('Retry'), onClick: retry }} />
        ) : (
          retry && <RetryButton size="sm" variant="outline" onClick={retry} label={t('Retry')} />
        )
      }
    />
  );
}

const failedWork = {
  answer: 'NoteAnswerFailed',
  improve: 'NoteImproveFailed',
  summarize: 'NoteSummarizeFailed',
  instruction: 'NoteInstructionFailed',
  convert: 'NoteConversionFailed'
} as const;

function failedAction(work: MessageVersion['origin'] | undefined) {
  return work && work in failedWork ? failedWork[work as keyof typeof failedWork] : undefined;
}

/** Names the work that failed, then the provider's cause when its workflow recorded one. */
export function WorkFailure({
  work,
  kind,
  help,
  retry,
  children
}: {
  /** The action, unless what stands around the failure already names it. */
  work?: MessageVersion['origin'];
  kind: ErrorKind | null | undefined;
  help?: string;
  retry?: ComponentProps<typeof AiFailureActions>['retry'];
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const failure = providerFailure(kind);
  const named = failedAction(work);
  const cause = t(failure ?? 'NoteWorkFailed');

  return (
    <ErrorState
      title={named ? t(named) : cause}
      description={named ? [failure && cause, help].filter(Boolean).join(' ') || cause : help}
      action={
        (retry || aiSettingsHelp(kind) || children) && (
          <AiFailureActions kind={kind} retry={retry}>
            {children}
          </AiFailureActions>
        )
      }
    />
  );
}

/** Work the learner stopped: not an error, and repeatable while its entry allows it. */
export function StoppedWork({
  retry
}: {
  retry?: ComponentProps<typeof AiFailureActions>['retry'];
}) {
  const { t } = useI18n();

  return (
    <Thinking
      label={t('NoteWorkStopped')}
      state="stopping"
      action={retry && <RetryButton size="sm" variant="ghost" {...retry} />}
    />
  );
}

export function NoteReadError({
  error,
  retry,
  layout = 'inline'
}: {
  error: unknown;
  retry?: () => void;
  layout?: 'page' | 'inline';
}) {
  const { t } = useI18n();

  return (
    <ErrorState
      layout={layout}
      title={t('NoteReadErrorTitle')}
      description={t(
        toStudyError(error).kind === 'not_found' ? 'NoteReadUnavailable' : 'NoteReadError'
      )}
      action={
        retry && <RetryButton size="sm" variant="outline" onClick={retry} label={t('Retry')} />
      }
    />
  );
}

export function ExecutionStatus({ requestId }: { requestId: string }) {
  const { t, date } = useI18n();
  const state = useQuery(
    orpc.workflows.executions.queryOptions({ input: { correlationId: requestId, limit: 30 } })
  );

  if (state.error) return <NoteReadError error={state.error} retry={() => void state.refetch()} />;

  return (
    <ExecutionLog
      label={t('NotePromptWork')}
      pendingLabel={t('NotePending')}
      items={(state.data?.items.toReversed() ?? []).map((item) => {
        const failure = item.outcome === 'failure';
        const Icon = failure ? ErrorIcon : workIcon(item.status);
        const timestamp = (value: bigint) =>
          value <= 8_640_000_000_000_000n ? date(value / 1000n) : t('workspace.dateUnavailable');

        return {
          id: item.id,
          title: t(workflowLabel(item.workflow)),
          status: t(`workspace.state.${failure ? 'failure' : item.status}`),
          icon: <Icon aria-hidden="true" />,
          metadata: [
            { label: t('NoteWorkStarted'), value: timestamp(item.createdAtMs) },
            { label: t('NoteWorkUpdated'), value: timestamp(item.updatedAtMs) },
            {
              label: t('NoteWorkElapsed'),
              value: t('NoteWorkSeconds', {
                seconds:
                  (item.updatedAtMs >= item.createdAtMs
                    ? item.updatedAtMs - item.createdAtMs
                    : 0n) / 1000n
              })
            }
          ],
          children: (
            <>
              {item.configurationWaitReason && (
                <ConfigurationWait reason={item.configurationWaitReason} />
              )}
              {failure && <WorkFailure kind={item.failureKind} />}
            </>
          )
        };
      })}
    />
  );
}

function workIcon(status: string) {
  switch (status) {
    case 'completed':
      return CompletedIcon;
    case 'cancelled':
      return CancelledIcon;
    case 'queued':
    case 'suspended':
    case 'cancelling':
      return QueuedIcon;
    default:
      return ThinkingIcon;
  }
}
