import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'rejects relative imports that ascend two or more directories across module edge forms',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'no-deep-relative-imports',
      {
        'apps/client/src/a.ts': `import '../x';
import '../../x';
export * from './../../../x';
type T = import('..\\\\..\\\\x').T;
import x = require('./../../x');
const y = import('../folder/../../x');
require('../../x');`
      },
      true
    );

    assert.strictEqual(diagnostics.length, 6, JSON.stringify(diagnostics));
    assert.ok(
      diagnostics.every(
        ({ message }) =>
          message ===
          'Define a package import alias instead of traversing two or more parent levels.'
      )
    );
  }
);

test.unit.stable(
  'allows shallow, non-import and application server or contract relative imports',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'no-deep-relative-imports',
      {
        'apps/client/src/a.ts': `import './x';
 import '../x';
 const text = '../../x';
 function f(require: (s: string) => void) { require('../../x');
 }`,
        'apps/server/src/notes/notes.service.ts': `import '../../core/x.ts';`,
        'packages/contracts/src/notes/dto/note.dto.ts': `import '../../projects/x.ts';`
      },
      true
    );

    expect(diagnostics).toStrictEqual([]);
  }
);
