import { CancelIcon } from '@study/icons';
import type { ChatMessage, Execution, MessageVersion } from '@study/server/api';
import { Button, ErrorState, IconButton, Thinking } from '@study/ui';
import { useQuery } from '@tanstack/react-query';

import { needsAiSettings } from '#client/lib/ai-failure.tsx';
import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { orpc } from '#client/lib/api/index.ts';
import { ConfigurationWait } from '#client/lib/configuration-wait.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { AgentProgress } from '../agent-progress';
import { useStopNoteWork } from './note-pending-work.queries';
import { useReplyProvenance, useWorkRetry } from './pending-message-work.queries';
import { NoteError, NoteReadError, StoppedWork, WorkFailure } from './status';
import { workActivityState, workStopped } from './work-state';

/** Shows the work behind a version until the version settles. */
export function PendingMessageWork({
  message,
  version
}: {
  message: ChatMessage;
  version: MessageVersion;
}) {
  const { t } = useI18n();
  const { provenance, receipt } = useReplyProvenance({
    noteId: message.noteId,
    messageId: message.id,
    versionId: version.id
  });
  const available = receipt?.state === 'available';
  const requestId = available || receipt?.state === 'unavailable' ? receipt.requestId : null;

  /** A conversion keeps no captured context, and its version only settles when its run does. */
  if (requestId)
    return (
      <PendingRequestWork
        key={requestId}
        message={message}
        version={version}
        requestId={requestId}
        stoppable={available}
      />
    );

  return (
    <>
      <Thinking label={t('NoteThinking')} />
      {provenance.error && (
        <NoteReadError error={provenance.error} retry={() => void provenance.refetch()} />
      )}
    </>
  );
}

function PendingRequestWork({
  message,
  version,
  requestId,
  stoppable
}: {
  message: ChatMessage;
  version: MessageVersion;
  requestId: string;
  stoppable: boolean;
}) {
  const model = usePendingRequestWork(requestId);
  const { work, cancel, execution, stopping } = model;

  if (!stopping && execution && (execution.outcome === 'failure' || workStopped(execution)))
    return <EndedWork message={message} version={version} execution={execution} />;

  return (
    <>
      <PendingWorkStatus model={model} requestId={requestId} stoppable={stoppable} />
      {execution && !stopping && <WorkProgress execution={execution} />}
      {work.error && <NoteReadError error={work.error} retry={() => void work.refetch()} />}
      {cancel.isError && <StopError model={model} requestId={requestId} />}
    </>
  );
}

function WorkProgress({ execution }: { execution: Execution }) {
  return (
    <>
      {execution.configurationWaitReason && (
        <ConfigurationWait reason={execution.configurationWaitReason} />
      )}
      <AgentProgress executionId={execution.id} />
    </>
  );
}

/**
 * Work that ended without writing its version, which can be requested again from here. When it
 * cannot be for now, the reason is given, unless the failure already leads to the same Settings.
 */
function EndedWork({
  message,
  version,
  execution
}: {
  message: ChatMessage;
  version: MessageVersion;
  execution: Execution;
}) {
  const { readiness, retry, error } = useWorkRetry(message, version);
  const stopped = workStopped(execution);
  const settingsOffered =
    !stopped && readiness === 'setup' && needsAiSettings(execution.failureKind);

  return (
    <>
      {stopped ? (
        <StoppedWork retry={retry} />
      ) : (
        <WorkFailure work={version.origin} kind={execution.failureKind} retry={retry} />
      )}
      {retry && !settingsOffered && <AiReadinessNotice tier="medium" state={readiness} />}
      {error && <NoteError error={error} />}
    </>
  );
}

function StopError({ model, requestId }: { model: PendingWork; requestId: string }) {
  const { t } = useI18n();

  return (
    <ErrorState
      title={t('NoteWorkStopError')}
      action={
        <Button
          size="sm"
          variant="ghost-muted"
          onClick={async () => {
            try {
              await orpc.workflows.executions.call({ correlationId: requestId, limit: 30 });
              model.work.refetch();
              model.cancel.reset();
            } catch {}
          }}
        >
          {t('LibraryRefresh')}
        </Button>
      }
    />
  );
}

function PendingWorkStatus({
  model,
  requestId,
  stoppable
}: {
  model: PendingWork;
  requestId: string;
  stoppable: boolean;
}) {
  const { t } = useI18n();
  const { execution, stopping, showCancel, cancel } = model;
  const state = workActivityState(execution, stopping);
  const labels = {
    stopping: 'NoteWorkStopping',
    waiting: 'NoteWorkWaiting',
    running: 'NoteThinking',
    attention: 'NoteWorkAttention'
  } as const;

  return (
    <Thinking
      label={t(labels[state])}
      state={state}
      action={
        stoppable &&
        execution &&
        showCancel && (
          <IconButton
            size="icon-sm"
            variant="ghost-muted"
            label={t('NoteCancel')}
            disabled={stopping || cancel.isError || !execution.canCancel}
            onClick={() => cancel.mutate({ kind: 'reply', title: null, requestId, execution })}
          >
            <CancelIcon aria-hidden="true" />
          </IconButton>
        )
      }
    />
  );
}

type PendingWork = ReturnType<typeof usePendingRequestWork>;

function usePendingRequestWork(requestId: string) {
  const work = useQuery(
    orpc.workflows.executions.queryOptions({ input: { correlationId: requestId, limit: 30 } })
  );
  const execution = work.isError ? undefined : work.data?.items[0];
  const cancel = useStopNoteWork();
  const stopping = cancel.isPending || execution?.status === 'cancelling';

  const showCancel = execution?.canCancel || stopping || cancel.isError;

  return { work, cancel, execution, stopping, showCancel };
}
