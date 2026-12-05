import { ORPCError } from '@orpc/client';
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

test('decodes an oRPC failure and preserves its typed reason and resource', () => {
  const cause = new ORPCError('BAD_REQUEST', {
    data: {
      kind: 'invalid_input',
      message: 'A linked item is retained',
      retryAfterMs: null,
      reason: 'notes.retained',
      resource: 'note_practice_evidence'
    }
  });

  expect(toStudyError(cause)).toMatchObject({
    kind: 'invalid_input',
    reason: 'notes.retained',
    resource: 'note_practice_evidence',
    cause
  });
});

test('native request aborts are cancelled rather than retried', () => {
  const cause = new DOMException('Aborted', 'AbortError');

  expect(toStudyError(cause)).toMatchObject({ kind: 'cancelled', cause });
});
