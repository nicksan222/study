import { describe, expect, test } from 'vite-plus/test';

import { deepEquals } from './deep-equals.ts';

const anchor = { type: 'url', url: 'https://example.test/', fragment: null };

const nested = { id: 12n, inputs: [{ kind: 'source', range: [0, 4] }, { kind: 'page' }], spec: {} };

const sparse: unknown[] = [];

sparse[1] = 1;

const pairs: (readonly [unknown, unknown])[] = [
  [anchor, { ...anchor }],
  [anchor, { fragment: null, url: 'https://example.test/', type: 'url' }],
  [anchor, { ...anchor, fragment: 'top' }],
  [anchor, { type: 'url', url: 'https://example.test/' }],
  [nested, structuredClone(nested)],
  [nested, { ...nested, id: 13n }],
  [nested, { ...nested, inputs: [{ kind: 'page' }, { kind: 'source', range: [0, 4] }] }],
  [nested, { ...nested, inputs: [...nested.inputs, { kind: 'page' }] }],
  [{ title: 'a', scope: undefined }, { title: 'a' }],
  [{ title: undefined }, { scope: undefined }],
  [{ title: 'a' }, { title: 'a', scope: null }],
  [Object.assign(Object.create(null), { a: 1 }), { a: 1 }],
  [sparse, [undefined, 1]],
  [
    [1, 2],
    [1, 2]
  ],
  [
    [1, 2],
    [2, 1]
  ],
  [[1], { 0: 1 }],
  [[], {}],
  [{}, {}],
  [null, undefined],
  [null, {}],
  [null, null],
  [0, -0],
  [Number.NaN, Number.NaN],
  [1, '1'],
  [1n, 1n],
  ['a', 'a']
];

describe('deepEquals', () => {
  test.each([false, true])('agrees with Bun on plain data when strict is %s', (strict) => {
    for (const [left, right] of pairs) {
      expect(deepEquals(left, right, strict), Bun.inspect([left, right])).toBe(
        Bun.deepEquals(left, right, strict)
      );
      expect(deepEquals(right, left, strict)).toBe(Bun.deepEquals(right, left, strict));
    }
  });

  test('ignores absent properties only when not strict', () => {
    expect(deepEquals({ title: 'a', scope: undefined }, { title: 'a' })).toBe(true);
    expect(deepEquals({ title: 'a', scope: undefined }, { title: 'a' }, true)).toBe(false);
  });

  test('equates an object that is not plain data only with itself', () => {
    const date = new Date(0);

    expect(deepEquals(date, date)).toBe(true);
    expect(deepEquals(date, new Date(0))).toBe(false);
  });
});
