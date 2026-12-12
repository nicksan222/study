import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { missingPlatforms, platforms } from './publish';

test('the updater feed must list every released platform', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;
  const entry = { signature: 'sig', url: 'https://example.com/study' };

  assert.deepEqual(
    missingPlatforms({ platforms: Object.fromEntries(platforms.map((name) => [name, entry])) }),
    []
  );
  assert.deepEqual(
    missingPlatforms({ platforms: { 'linux-x86_64': entry, 'darwin-aarch64': entry } }),
    ['linux-aarch64', 'windows-x86_64']
  );
  assert.deepEqual(missingPlatforms({}), platforms);
});
