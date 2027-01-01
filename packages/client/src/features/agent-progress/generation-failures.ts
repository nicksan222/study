import type { ErrorKind } from '@study/server/api';

import { aiFailures } from '#client/lib/ai-failure.tsx';

/** Why generated work stopped, in words that say what to do next. */
export const generationFailures = {
  ...aiFailures,
  cancelled: 'PracticeGenerationFailureCancelled',
  internal: 'PracticeGenerationFailureInternal',
  invalid_input: 'PracticeGenerationFailureInvalidInput',
  not_enough: 'PracticeGenerationFailureNotEnough',
  not_found: 'PracticeGenerationFailureNotFound',
  unsupported: 'PracticeGenerationFailureUnsupported'
} as const satisfies Record<ErrorKind, string>;
