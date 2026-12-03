/** @file Checks domain error identity and retry metadata survive normalization, while unknown causes receive safe public messages and retain their private cause. */

import { encodeFailure, StudyError } from '@study/contracts';
import { test } from '@study/testing';

import {
  asStudyError,
  classifyError,
  normalizeError
} from '#server/platform/errors/classify-error';

test.unit.stable(
  'normalization preserves domain failure identity and retry metadata',
  ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const cause = new Error('provider');
    const failure = new StudyError('rate_limited', 'slow down', { cause, retryAfterMs: 42 });

    assert.strictEqual(normalizeError(failure), failure);
    assert.strictEqual(normalizeError(failure).cause, cause);
  }
);

test.unit.stable(
  'normalization classifies unknown causes without exposing their messages',
  ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const cause = Object.assign(new Error('private path'), { code: 'EACCES' });
    const failure = normalizeError(cause);

    assert.ok(failure.kind === 'config');
    assert.ok(failure.message === 'Required resource is not accessible');
    assert.strictEqual(failure.cause, cause);
    assert.ok(failure.retryAfterMs === null);

    const sqlite = (errno: number) => ({ code: 'SQLITE_ERROR', errno });
    const kinds = [
      [{ code: 'ENOENT' }, 'not_found'],
      [{ code: 'ECONNRESET' }, 'transient'],
      [{ code: 'ERR_OUT_OF_RANGE' }, 'invalid_input'],
      [sqlite(787), 'not_found'],
      [sqlite(517), 'transient'],
      [sqlite(6), 'transient'],
      [sqlite(2067), 'invalid_input'],
      [sqlite(19), 'internal'],
      [{ code: 'constructor' }, 'internal'],
      ['opaque', 'internal'],
      [null, 'internal']
    ] as const;

    for (const [input, kind] of kinds) assert.strictEqual(classifyError(input).kind, kind);
  }
);

test.unit.stable(
  'typed failures become StudyError instances without losing identity or public fields',
  ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const failure = new StudyError('rate_limited', 'slow down', { retryAfterMs: 42 });
    const decoded = {
      kind: 'rate_limited',
      message: 'busy',
      retryAfterMs: 7,
      resource: 'ai_capacity'
    } as const;
    const rebuilt = asStudyError(decoded);

    assert.strictEqual(asStudyError(failure), failure);
    assert.ok(rebuilt instanceof StudyError);
    assert.deepStrictEqual(encodeFailure(rebuilt), decoded);
  }
);
