import type { Execution } from '@study/server/api';

/** Cancelling a run settles it as a failure, which nobody needs to be warned about. */
export function workStopped(execution: Execution | undefined) {
  return execution?.status === 'cancelled' || execution?.failureKind === 'cancelled';
}

/** Waiting and cancellation remain visible without pretending that execution is active. */
export function workActivityState(execution: Execution | undefined, stopping: boolean) {
  if (stopping) return 'stopping';

  if (execution?.outcome === 'failure') return 'attention';

  if (execution?.status === 'suspended') return 'waiting';

  return 'running';
}
