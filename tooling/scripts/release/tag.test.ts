import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { parseIncrement, preflightProblems } from './tag';

test.for([
  ['', undefined],
  ['  ', undefined],
  ['patch', 'patch'],
  ['minor', 'minor'],
  ['major', 'major'],
  ['1.2.3', '1.2.3'],
  ['v1.2.3', '1.2.3']
] as const)(
  'the version request %j releases %s',
  ([request, increment], { assert: assertions }) => {
    const assert: UnitAssert = assertions;

    assert.equal(parseIncrement(request), increment);
  }
);

test.for(['1.2', 'latest', '1.2.3-beta', '1.2.3; rm -rf /'])(
  'the version request %j is refused before anything is tagged',
  (request, { assert: assertions }) => {
    const assert: UnitAssert = assertions;

    assert.throws(() => parseIncrement(request), 'Expected a version like 1.2.3');
  }
);

test('a release needs the updater key and a commit on main', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  assert.deepEqual(preflightProblems({ publicKey: 'key', onMain: true }), []);
  assert.deepEqual(preflightProblems({ publicKey: ' ', onMain: false }), [
    'Set the STUDY_UPDATE_PUBLIC_KEY repository variable',
    'Release a commit that is on main'
  ]);
});
