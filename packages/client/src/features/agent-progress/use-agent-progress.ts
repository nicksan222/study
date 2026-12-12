import type { AgentProgressInput } from '@study/server/api';
import { useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';

/** Persisted progress snapshots follow background workflow revisions. */
export function useAgentProgress(input: AgentProgressInput) {
  const state = useQuery(orpc.workflows.agentProgress.queryOptions({ input }));

  return { ...state, runs: state.data ?? [] };
}
