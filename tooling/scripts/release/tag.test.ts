import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { preflightProblems, taggedVersion } from './tag';

test.for([
  [[], undefined],
  [['nightly', 'v1.2'], undefined],
  [['v1.2.3'], '1.2.3'],
  [['v1.10.0', 'v1.9.4', 'v2.0.0-beta'], '1.10.0'],
  [['v2.0.0', 'v10.0.0'], '10.0.0']
] as const)('the commit tags %j release %s', ([tags, version], { assert: assertions }) => {
  const assert: UnitAssert = assertions;

  assert.equal(taggedVersion(tags), version);
});

test('a release needs the updater key and a commit on main', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  assert.deepEqual(preflightProblems({ publicKey: 'key', onMain: true }), []);
  assert.deepEqual(preflightProblems({ publicKey: ' ', onMain: false }), [
    'Set the STUDY_UPDATE_PUBLIC_KEY repository variable',
    'Release a commit that is on main'
  ]);
});
