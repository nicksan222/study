import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('rejects assertion modules and test-runner imports in production code', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'assertion-boundary', {
    'src/a.ts': `import a from 'node:assert';
 export * from 'assert/strict';
 const b = require('node:assert/strict');
 import('assert');
 import { expect } from 'vite-plus/test';
`,
    'src/a.test.ts': `import { expect } from 'vite-plus/test';
 const fixture = "import a from 'assert'";
 function f(require: (x: string) => unknown) { require('assert');
 }`
  });

  assert.strictEqual(diagnostics.length, 5, JSON.stringify(diagnostics));
});

test('blocks native testing fixtures in production while permitting the canonical adapter and test helpers', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'assertion-boundary',
    {
      'packages/server/src/production.ts': "import { test } from '@study/tooling/testing/unit';",
      'tooling/testing/unit.ts': "import { test } from 'vite-plus/test';",
      'packages/server/test/testing/helper.ts': "import { assert } from 'vite-plus/test';",
      'packages/server/src/settings/platform.stub.ts':
        "import { defineStub } from '@study/server/testing/support';",
      'tooling/testing/integrations/fixture.ts':
        "import { temporaryDirectory } from '@study/server/testing/support';"
    },
    true
  );

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  assert.ok(diagnostics[0]?.filename.endsWith('/production.ts'));
});

test('allows the public test policy only in canonical runner configuration files', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'assertion-boundary',
    {
      'vite.config.ts': "import { testPolicy } from '@study/server/testing/support';",
      'packages/client/playwright.config.ts':
        "import { testPolicy } from '@study/server/testing/support';",
      'apps/web/playwright.config.ts':
        "import { testPolicy } from '@study/server/testing/support';",
      'packages/server/src/core/config/config.service.ts':
        "import { testPolicy } from '@study/server/testing/support';"
    },
    true
  );

  expect(diagnostics).toHaveLength(1);
  expect(
    diagnostics[0]?.filename.endsWith('/packages/server/src/core/config/config.service.ts')
  ).toBe(true);
});
