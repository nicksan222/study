import { assistantAgentNames } from '@study/server/api';
import type { MessageId, Execution } from '@study/server/api';
import { useMutation, useQuery } from '@tanstack/react-query';

import { useAgentProgress } from '#client/features/agent-progress/index.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc } from '#client/lib/api/index.ts';

/** Whether an agent run is the assistant answering, rather than compaction or other work. */
export const isReplyRun = (run: { agentId: string }) =>
  run.agentId === assistantAgentNames.assistant || run.agentId === assistantAgentNames.notebook;

/** Live progress and the outcome of the exact durable reply request. */
export function useReply(requestId: string) {
  const progress = useAgentProgress({ correlationId: requestId });
  const work = useQuery(
    orpc.workflows.executions.queryOptions({ input: { correlationId: requestId, limit: 1 } })
  );

  return {
    run: progress.runs.findLast(isReplyRun),
    compacting: progress.runs.some(
      (run) => run.agentId === assistantAgentNames.compaction && run.status === 'running'
    ),
    outcome: replyOutcome(work.data?.items[0]),
    unreadable: work.isLoadingError,
    reading: work.isFetching,
    read: () => void work.refetch()
  };
}

/** Asks for the same reply again once its model can answer. */
export function useResend(messageId: MessageId) {
  const readiness = useAiReadiness('smart');
  const resend = useMutation(orpc.notes.reanswer.mutationOptions());

  return {
    error: resend.error,
    disabled: resend.isPending || readiness !== 'ready',
    send: () => void resend.mutateAsync({ messageId }).catch(() => {})
  };
}

/** Why a reply has nothing more to show. A parked reply resumes by itself once setup is fixed. */
function replyOutcome(execution: Execution | undefined) {
  if (execution?.status === 'suspended' && execution.configurationWaitReason)
    return { state: 'parked', reason: execution.configurationWaitReason } as const;

  if (execution?.status === 'cancelled') return { state: 'stopped' } as const;

  if (execution?.outcome === 'failure')
    return { state: 'failed', kind: execution.failureKind } as const;

  return undefined;
}
