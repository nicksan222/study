import type { ErrorKind, MessageId, executionSchema } from '@study/contracts';
import { rpc } from '@study/contracts/react';

import { useAgentProgress } from '#client/features/agent-progress/index.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';

/** Keeps cancellation, retry and live progress tied to the exact durable reply request. */
export function useReply(requestId: string, messageId: MessageId) {
  const readiness = useAiReadiness('smart');
  const progress = useAgentProgress({ correlationId: requestId });
  const work = rpc.workflows.executions.useQuery({ correlationId: requestId, limit: 1 });
  const execution = work.data?.items[0];
  const outcome = replyOutcome(execution);
  const retry = rpc.notes.reanswer.useMutation();

  return {
    run: progress.runs.findLast(
      (run) => run.agentId === 'assistant' || run.agentId === 'note-assistant'
    ),
    compacting: progress.runs.some(
      (run) => run.agentId === 'assistant-compaction' && run.status === 'running'
    ),
    ...outcome,
    actionError: [retry, work].some((result) => result.isError),
    readiness,
    retrying: retry.isPending,
    retry: () => {
      if (readiness === 'ready') void retry.mutateAsync({ messageId }).catch(() => {});
    }
  };
}

/** A reply waiting on provider configuration resumes by itself once setup is fixed. */
function replyOutcome(execution: typeof executionSchema.Type | undefined) {
  const waiting = execution?.status === 'suspended' && execution.configurationWaitReason !== null;

  return {
    failed: waiting || execution?.outcome === 'failure' || execution?.status === 'cancelled',
    waiting,
    stopped: execution?.status === 'cancelled',
    failure: waiting ? ('setup' as const) : failurePresentation(execution?.failureKind)
  };
}

/** Credentials and configuration need setup; provider faults are worth sending again as-is. */
function failurePresentation(kind: ErrorKind | null | undefined) {
  if (kind === 'auth' || kind === 'config') return 'setup' as const;

  if (kind === 'transient' || kind === 'model_unavailable' || kind === 'rate_limited')
    return 'provider' as const;

  return 'reply' as const;
}
