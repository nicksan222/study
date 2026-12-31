import type { ErrorKind } from '@study/server/api';

/** Why generated work stopped, in words that say what to do next. */
export const generationFailures = {
  auth: 'PracticeGenerationFailureAuth',
  cancelled: 'PracticeGenerationFailureCancelled',
  config: 'PracticeGenerationFailureConfig',
  internal: 'PracticeGenerationFailureInternal',
  invalid_input: 'PracticeGenerationFailureInvalidInput',
  model_unavailable: 'PracticeGenerationFailureModelUnavailable',
  not_enough: 'PracticeGenerationFailureNotEnough',
  not_found: 'PracticeGenerationFailureNotFound',
  rate_limited: 'PracticeGenerationFailureRateLimited',
  transient: 'PracticeGenerationFailureTransient',
  unsupported: 'PracticeGenerationFailureUnsupported'
} as const satisfies Record<ErrorKind, string>;
