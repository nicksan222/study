import type { AgentProgressInput } from '@study/contracts';

import { rpc } from '#client/lib/api/rpc.ts';

/** Persisted progress snapshots follow background workflow revisions. */
export function useAgentProgress(input: AgentProgressInput) {
  const state = rpc.workflows.agentProgress.useQuery(input);

  return { ...state, runs: state.data ?? [] };
}
