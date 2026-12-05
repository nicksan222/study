import type { ErrorKind } from '@study/contracts';

import type { StepOutcome } from '../../../core/workflows/step-outcome.ts';

const unavailableKinds: readonly ErrorKind[] = ['invalid_input', 'not_found', 'cancelled'];

/** Whether a failed outcome reports that the note content it worked on is gone. */
export function unavailable(result: StepOutcome<unknown>): boolean {
  return !result.ok && unavailableKinds.includes(result.kind);
}
