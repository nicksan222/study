import { encodeFailure, StudyError } from '@study/contracts';
import { describe, expect, test } from 'vite-plus/test';

import { asStudyError, classifyError, httpStatusOf, normalizeError } from './classify-error.ts';

describe('classifyError', () => {
  test('normalization preserves domain failure identity and retry metadata', () => {
    const cause = new Error('provider');
    const failure = new StudyError('rate_limited', 'slow down', { cause, retryAfterMs: 42 });

    expect(normalizeError(failure)).toBe(failure);
    expect(normalizeError(failure).cause).toBe(cause);
  });

  test('unknown causes are classified without exposing their messages', () => {
    const cause = Object.assign(new Error('private path'), { code: 'EACCES' });
    const failure = normalizeError(cause);

    expect(failure.kind).toBe('config');
    expect(failure.message).toBe('Required resource is not accessible');
    expect(failure.cause).toBe(cause);
    expect(failure.retryAfterMs).toBeNull();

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

    for (const [input, kind] of kinds) expect(classifyError(input).kind).toBe(kind);
  });

  test('typed failures become StudyError instances without losing public fields', () => {
    const failure = new StudyError('rate_limited', 'slow down', { retryAfterMs: 42 });
    const decoded = {
      kind: 'rate_limited',
      message: 'busy',
      retryAfterMs: 7,
      resource: 'ai_capacity'
    } as const;
    const rebuilt = asStudyError(decoded);

    expect(asStudyError(failure)).toBe(failure);
    expect(rebuilt).toBeInstanceOf(StudyError);
    expect(encodeFailure(rebuilt)).toStrictEqual(decoded);
  });

  test('kinds map to HTTP statuses', () => {
    expect([
      httpStatusOf('not_found'),
      httpStatusOf('invalid_input'),
      httpStatusOf('cancelled')
    ]).toStrictEqual([404, 400, 500]);
  });
});
