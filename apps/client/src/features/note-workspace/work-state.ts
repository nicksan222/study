import type { Execution } from '@study/server/api';

/** Waiting and cancellation remain visible without pretending that execution is active. */
export function workActivityState(execution: Execution | undefined, stopping: boolean) {
  if (stopping) return 'stopping';

  if (execution?.outcome === 'failure') return 'attention';

  if (execution?.status === 'suspended') return 'waiting';

  return 'running';
}
