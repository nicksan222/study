import { expect, test } from 'vite-plus/test';

import { encodeFailure, failureSchema, isFailure, StudyError } from './errors.ts';

test.for([undefined, 'ai_capacity'] as const)(
  'failure JSON remains recognizable without a typed decoder: %s',
  (resource) => {
    const failure = new StudyError('rate_limited', 'Busy', resource ? { resource } : undefined);
    const stored: unknown = JSON.parse(JSON.stringify(encodeFailure(failure)));

    expect(isFailure(stored)).toBe(true);
    expect(stored).toMatchObject({ kind: 'rate_limited', message: 'Busy', retryAfterMs: null });
    expect(failureSchema.parse(stored).resource).toBe(resource);
  }
);
