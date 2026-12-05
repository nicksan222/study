import { expect, test } from 'vite-plus/test';

import { modelJson, sortedJson } from './assistant-json.ts';

test('canonicalizes replay arguments independently of property order while preserving array order', () => {
  const first = modelJson({ pages: [9n, 2n], target: { note: 12n, active: true } });
  const equivalent = modelJson({ target: { active: true, note: 12n }, pages: [9n, 2n] });
  const reordered = modelJson({ pages: [2n, 9n], target: { note: 12n, active: true } });

  expect(first).toStrictEqual({ pages: ['9', '2'], target: { note: '12', active: true } });
  expect(sortedJson(first)).toBe(sortedJson(equivalent));
  expect(sortedJson(first)).not.toBe(sortedJson(reordered));
});
