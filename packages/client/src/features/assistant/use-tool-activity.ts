import type { ChatMessage } from '@study/server/api';
import { skipToken, useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

import { settledAgentTool } from '../agent-progress';
import { useAssistantReply } from './assistant.queries';
import { isReplyRun } from './use-reply';

/** Keeps the disclosure mounted as a reply settles, and reloads it after navigation. */
export function useToolActivity(message: ChatMessage) {
  const provenance = useAssistantReply(message);
  const requestId = provenance.data?.state === 'available' ? provenance.data.requestId : undefined;
  const progress = useQuery(
    orpc.workflows.agentProgress.queryOptions({
      input: requestId ? { correlationId: requestId } : skipToken
    })
  );
  const tools = (progress.data?.filter(isReplyRun) ?? []).flatMap((run) =>
    run.tools.map((tool) => ({
      ...settledAgentTool(tool, run),
      activityId: `${run.runId}:${tool.toolCallId}`
    }))
  );
  // Until the reply is committed, its own state reports an unreadable request or a provider fault.
  const answered =
    message.versions.find((version) => version.id === message.activeVersionId)?.status ===
    'complete';

  return {
    tools,
    error: progress.isError || (answered && provenance.isError),
    retry: () => {
      void provenance.refetch();

      if (requestId) void progress.refetch();
    }
  };
}
