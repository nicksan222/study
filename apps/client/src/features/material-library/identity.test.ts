import { materialVersionIdSchema } from '@study/server/api';
import { test } from 'vite-plus/test';

import { materialId, versionId } from './identity';

test('validates route identities instead of accepting numeric prefixes or nonpositive IDs', ({
  expect
}) => {
  for (const input of ['0', '-1', '1abc', '1.5', '', '9223372036854775808']) {
    expect(() => materialId(input)).toThrow();
    expect(() => versionId(input)).toThrow();
  }

  expect(materialId('12')).toBe(12n);
  expect(versionId('42')).toBe(materialVersionIdSchema.parse(42n));
});
