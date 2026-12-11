import { expect, test } from 'vite-plus/test';

import { fromFailure, importContentUnavailable, invalidInput, notFound } from './errors.ts';

test('preserves the provider failure as the cause of an invalid transfer', () => {
  const cause = new TypeError('Invalid file content');

  expect(invalidInput('Invalid integration content', { cause })).toMatchObject({
    kind: 'invalid_input',
    cause
  });
});

test('distinguishes lost staged content from an unknown import or transient workflow failure', () => {
  expect(importContentUnavailable()).toMatchObject({ kind: 'internal' });
  expect(notFound()).toMatchObject({ kind: 'not_found' });
  expect(fromFailure('transient', 'Publication failed')).toMatchObject({
    kind: 'transient',
    message: 'Publication failed'
  });
});
