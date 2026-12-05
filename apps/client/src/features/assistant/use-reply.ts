import { assistantAgentNames } from '@study/server/api';
import type { ErrorKind, MessageId, Execution } from '@study/server/api';
import { useMutation, useQuery } from '@tanstack/react-query';

import { useAgentProgress } from '#client/features/agent-progress/index.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc } from '#client/lib/api/index.ts';

/** Whether an agent run is the assistant answering, rather than compaction or other work. */
export const isReplyRun = (run: { agentId: string }) =>
  run.agentId === assistantAgentNames.assistant || run.agentId === assistantAgentNames.notebook;

/** Credentials and configuration need setup; provider faults are worth sending again as-is. */
const failurePresentations: Partial<Record<ErrorKind, 'setup' | 'provider'>> = {
  auth: 'setup',
  config: 'setup',
  transient: 'provider',
  model_unavailable: 'provider',
  rate_limited: 'provider'
};

/** Keeps cancellation, retry and live progress tied to the exact durable reply request. */
export function useReply(requestId: string, messageId: MessageId) {
  const readiness = useAiReadiness('smart');
  const progress = useAgentProgress({ correlationId: requestId });
  const work = useQuery(
    orpc.workflows.executions.queryOptions({ input: { correlationId: requestId, limit: 1 } })
  );
  const retry = useMutation(orpc.notes.reanswer.mutationOptions());

  return {
    run: progress.runs.findLast(isReplyRun),
    compacting: progress.runs.some(
      (run) => run.agentId === assistantAgentNames.compaction && run.status === 'running'
    ),
    ...replyOutcome(work.data?.items[0]),
    actionError: retry.isError || work.isError,
    readiness,
    retrying: retry.isPending,
    retry: () => {
      if (readiness === 'ready') void retry.mutateAsync({ messageId }).catch(() => {});
    }
  };
}

/** A reply waiting on provider configuration resumes by itself once setup is fixed. */
function replyOutcome(execution: Execution | undefined) {
  if (!execution)
    return { failed: false, waiting: false, stopped: false, failure: 'reply' as const };

  const waiting = execution.status === 'suspended' && execution.configurationWaitReason !== null;
  const stopped = execution.status === 'cancelled';
  const kind = execution.failureKind;

  return {
    failed: waiting || stopped || execution.outcome === 'failure',
    waiting,
    stopped,
    failure: waiting
      ? ('setup' as const)
      : ((kind && failurePresentations[kind]) ?? ('reply' as const))
  };
}
