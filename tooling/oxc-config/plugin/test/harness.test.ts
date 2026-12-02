import { test } from '@study/testing';

import { lintRule } from './utils.ts';

test.unit.stable(
  'isolated rule ignores unrelated default lint violations',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'server-layer-boundary', {
      'src/features/notes/service/unused.ts': 'const unused = 1;\n'
    });

    expect(diagnostics).toStrictEqual([]);
  }
);
