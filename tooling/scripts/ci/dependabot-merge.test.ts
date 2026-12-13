import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { basicAuthHeader, changesRootWorkspace, retry } from './dependabot-merge';

test.for([
  [['package.json'], true],
  [['package-lock.json'], true],
  [['apps/desktop/package.json'], true],
  [['packages/client/package.json'], true],
  [['tooling/package.json'], true],
  [['apps/landing/package.json', 'apps/landing/bun.lock'], false],
  [['packages/client/src/package.json'], false],
  [['.github/workflows/ci.yml'], false],
  [[''], false]
] as const)(
  'changes to %j regenerate the root lockfile: %s',
  ([paths, expected], { assert: assertions }) => {
    const assert: UnitAssert = assertions;

    assert.equal(changesRootWorkspace(paths), expected);
  }
);

test('the push header carries the token as basic credentials', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  assert.equal(basicAuthHeader('secret'), 'AUTHORIZATION: basic eC1hY2Nlc3MtdG9rZW46c2VjcmV0');
});

test('dispatch retries until an attempt succeeds and rethrows the last failure', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  let calls = 0;

  assert.equal(
    await retry(3, 0, async () => {
      calls += 1;

      if (calls < 3) throw new Error(`attempt ${calls}`);

      return 'dispatched';
    }),
    'dispatched'
  );

  calls = 0;
  const failure = await retry(2, 0, async () => {
    calls += 1;

    throw new Error(`attempt ${calls}`);
  }).catch((error: Error) => error.message);

  assert.equal(failure, 'attempt 2');
  assert.equal(calls, 2);
});
