import { expect, test } from 'vite-plus/test';

import { canonicalJson } from './edit-intent.decoder.ts';

test('compare intents independently of object field order but preserve array order', () => {
  const first = '{"z":{"two":2,"one":1},"a":[{"y":true,"x":null},3]}';
  const equivalent = '{"a":[{"x":null,"y":true},3],"z":{"one":1,"two":2}}';
  const reordered = '{"a":[3,{"x":null,"y":true}],"z":{"one":1,"two":2}}';

  expect(canonicalJson(first)).toBe(equivalent);
  expect(canonicalJson(equivalent)).toBe(equivalent);
  expect(canonicalJson(reordered)).not.toBe(equivalent);
});
