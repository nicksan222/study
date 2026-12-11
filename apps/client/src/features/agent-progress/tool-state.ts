import type { AgentProgress, AgentToolProgress } from '@study/server/api';

export function settledAgentTool(tool: AgentToolProgress, run: AgentProgress): AgentToolProgress {
  if (tool.status !== 'running') return tool;

  if (run.status === 'cancelled' || run.executionStatus === 'cancelled')
    return { ...tool, status: 'cancelled' };

  if (run.status === 'failed' || run.executionStatus === 'completed')
    return {
      ...tool,
      status: 'failed',
      errorKind: tool.errorKind ?? run.failureKind ?? 'internal'
    };

  return tool;
}
