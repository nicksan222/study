import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('contract fixtures own temporary paths while diagnostic globs may read test results', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'build-artifact-ownership', {
    'apps/client/test/e2e/harness/good.test.ts': `
      const directory = await temporaryArtifacts();
      new Bun.Glob(\`test-results/workers/\${process.pid}-*.json\`);
    `,
    'apps/client/test/e2e/harness/leak.test.ts':
      'const directory = `test-results/contracts/${crypto.randomUUID()}`;',
    'apps/client/test/e2e/harness/fixed.test.ts': "const directory = 'test-results/focus';",
    'apps/client/test/e2e/journey.test.ts': "const directory = 'test-results/focus';"
  });

  expect(paths).toEqual([
    'apps/client/test/e2e/harness/fixed.test.ts',
    'apps/client/test/e2e/harness/leak.test.ts'
  ]);
});
