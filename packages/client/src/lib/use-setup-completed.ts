import { useState } from 'react';

import type { AiReadiness } from './ai-readiness.ts';

/**
 * Whether the missing AI setup behind a failure has since been completed, so its cause is
 * outdated. A failure that appears while AI is ready keeps its cause: its setup never changed.
 */
export function useSetupCompleted(state: AiReadiness, failed: boolean): boolean {
  const [missing, setMissing] = useState(false);
  const seen = failed && (missing || state === 'setup');

  if (seen !== missing) setMissing(seen);

  return seen && state === 'ready';
}
