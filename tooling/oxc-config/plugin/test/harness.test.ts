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

test.unit.stable(
  'isolated rule loads the plugin and reports its diagnostic and path',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'server-layer-boundary', {
      'src/features/notes/service/bad.ts':
        "export { MaterialsStore } from '#server/features/materials/store/index';\n"
    });

    assert.strictEqual(diagnostics.length, 1);
    assert.strictEqual(diagnostics[0]!.code, 'study(server-layer-boundary)');
    assert.ok(diagnostics[0]!.filename.endsWith('/service/bad.ts'));
  }
);
