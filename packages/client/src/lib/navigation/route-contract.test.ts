import { test } from 'vite-plus/test';

import { validateSearch } from './route-contract';

test('preserves decimal IDs above the safe integer range without numeric coercion', ({
  expect
}) => {
  expect(validateSearch({ project: '9223372036854775807' })).toEqual({
    project: '9223372036854775807'
  });
});

test('drops malformed IDs and unknown URL state', ({ expect }) => {
  expect(validateSearch({ project: 'no', other: 'x' })).toEqual({});
  expect(validateSearch({ project: 123 })).toEqual({});
});

test('keeps authored and learning version references separate without losing bigint precision', ({
  expect
}) => {
  expect(validateSearch({ pageVersion: '9007199254740993', version: '7' })).toEqual({
    pageVersion: '9007199254740993',
    version: '7'
  });
  expect(() => validateSearch({ pageVersion: '9223372036854775808' })).toThrow();
});

test('keeps exact attempt identities', ({ expect }) => {
  expect(validateSearch({ attempt: '9007199254740993' })).toEqual({
    attempt: '9007199254740993'
  });
  expect(() => validateSearch({ attempt: '9223372036854775808' })).toThrow();
});
