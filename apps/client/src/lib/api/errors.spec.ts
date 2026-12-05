import { StudyError } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { toStudyError } from './errors.ts';

test('preserves canonical failures', () => {
  const error = new StudyError('auth', 'login');

  expect(toStudyError(error)).toBe(error);
});

test('decodes structured server failures and retry hints without matching messages', () => {
  const error = { message: 'limited', kind: 'rate_limited', retryAfterMs: 500 };
  const failure = toStudyError(error);

  expect(failure.kind).toBe('rate_limited');
  expect(failure.retryAfterMs).toBe(500);
  expect(failure.cause).toBe(error);
});

test('classifies transport failures and retains their original cause', () => {
  const cause = new TypeError('network');
  const failure = toStudyError(cause);

  expect(failure.kind).toBe('transient');
  expect(failure.cause).toBe(cause);
});
