import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from './utils.ts';

test('isolated rule ignores unrelated default lint violations', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'server-layout', {
    'src/notes/notes.service.ts': 'const unused = 1;\n'
  });

  expect(diagnostics).toStrictEqual([]);
});
