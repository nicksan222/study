/** @file Reads a bounded persisted agent progress snapshot. */

import type { agentProgressInputSchema } from '@study/contracts';
import { agentProgressLimit } from '@study/contracts';
import type { useStore } from '@study/server';
import type { Effect } from 'effect';

import type { AgentProgressStore } from '#server/features/workflows/store/agent-progress';

export function makeAgentProgress(
  progressStore: Effect.Success<ReturnType<typeof useStore<typeof AgentProgressStore>>>
) {
  return (input: typeof agentProgressInputSchema.Type) =>
    progressStore.agentProgress({ scope: input, limit: agentProgressLimit });
}
