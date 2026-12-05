import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('rejects chained type assertions that bypass type checking', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'no-double-assertion',
    { 'src/domain.ts': 'const value = input as unknown as string;' },
    false
  );

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
});

test('allows single assertions and skips tests while catching angle assertions', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'no-double-assertion', {
    'src/a.ts':
      'const a = <string><any>value; const b = value as string; const c = value as const;',
    'src/a.test.ts': 'const a = value as unknown as string;'
  });

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
});
