import { expect, test } from 'vite-plus/test';

import { isRetryable } from '../api/errors.ts';
import {
  fromFailure,
  invalidConfiguration,
  missingOriginalSourceRevision,
  temporarilyUnavailable
} from './errors.ts';

test('marks fetch timeouts retryable and retains the underlying error', () => {
  const cause = new Error('socket timed out');
  const error = temporarilyUnavailable({ cause });

  expect(error).toMatchObject({ kind: 'transient', cause });
  expect(isRetryable(error.kind)).toBe(true);
});

test('distinguishes missing original evidence from model setup failures', () => {
  expect(missingOriginalSourceRevision()).toMatchObject({
    kind: 'not_found',
    message: 'Exact original source revision is unavailable'
  });
  expect(invalidConfiguration()).toMatchObject({
    kind: 'config',
    message: 'PDF conversion strategy is unavailable'
  });
});

test('reconstitutes failures journaled by a source workflow without changing their category', () => {
  const error = fromFailure('cancelled', 'Source capture stopped');

  expect(error).toMatchObject({ kind: 'cancelled', message: 'Source capture stopped' });
  expect(isRetryable(error.kind)).toBe(false);
});
