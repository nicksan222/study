import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test.for([
  [
    'requires assertions instead of return guards in test callbacks',
    {
      'src/a.test.ts': `import { test } from 'vite-plus/test';
 const check = test;
 check('x', () => { if (!x) return;
 if (!y) { throw new Error('missing');
 } [1].map(() => { return;
 });
 });
`,
      'src/a.ts': `if (!x) { throw new Error('missing'); }`
    },
    2
  ],
  [
    'rejects unbraced guard throws while allowing a final callback return',
    {
      'src/a.test.ts': `import { test } from 'vite-plus/test';
 test('x', () => { if (!x) throw new Error('missing');
 return;
 });
`
    },
    1
  ],
  [
    'tracks namespace and constant aliases while respecting shadowed Error and test bindings',
    {
      'src/aliases.test.ts': `import * as runner from 'vite-plus/test'; import { test } from 'vite-plus/test';
      const check = test;
      check('alias', () => { if (!value) throw new Error('missing'); });
      runner.test.each([1])('namespace', () => { if (!value) return; });
      const extended = test.extend({});
      extended('fixture', () => { if (!value) return; });
      function helper(test) { test('local', () => { if (!value) return; }); }
      test('shadowed Error', () => { class Error {} if (!value) throw new Error(); });`
    },
    3
  ],
  [
    'preserves deliberate callback failures, helpers, and non-guard branches',
    {
      'src/callbacks.test.ts': `import { test } from 'vite-plus/test';
      test('rollback', () => { transaction(() => { throw new Error('rollback'); }); });
      test('helper', () => { function helper() { if (!value) return; } helper(); });
      test('branch', () => { if (mode) { record(); throw new Error('injected'); } });
      test('done', () => { return; });`
    },
    0
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'test-guard-assertions', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});

test('preserves browser journey layout failure guards', async ({ expect, assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'test-guard-assertions', {
    'packages/client/test/e2e/empty-note.test.ts': `import { test } from 'vite-plus/test';
      test('empty note', () => { if (!top) throw new Error('Saved note has no layout box'); });`
  });

  expect(diagnostics).toHaveLength(0);
});
