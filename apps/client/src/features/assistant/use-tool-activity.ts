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
  const runs = progress.data?.filter(isReplyRun) ?? [];

  return {
    tools: runs.flatMap((run) =>
      run.tools.map((tool) => ({
        ...settledAgentTool(tool, run),
        activityId: `${run.runId}:${tool.toolCallId}`
      }))
    ),
    error: provenance.isError || progress.isError,
    retry: () => {
      void provenance.refetch();

      if (requestId) void progress.refetch();
    }
  };
}
