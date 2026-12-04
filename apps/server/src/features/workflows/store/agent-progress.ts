/** @file Reads bounded durable agent progress snapshots. */

import type { agentProgressInputSchema } from '@study/contracts';
import { agentProgressLimit } from '@study/contracts';
import { agentProgressSnapshot } from '@study/server';
import type { StoreResources } from '@study/server';

/** Agent progress access over one transaction. */
export function makeAgentProgressRows({ db }: StoreResources) {
  return {
    agentProgress(scope: typeof agentProgressInputSchema.Type) {
      return agentProgressSnapshot({ db }, scope, agentProgressLimit);
    }
  };
}
