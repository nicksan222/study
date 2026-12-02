import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable.for([
  {
    name: 'requires assertions instead of return guards in test callbacks',
    files: {
      'src/a.test.ts': `import { test } from '@study/testing';
 const check = test.unit.stable;
 check('x', () => { if (!x) return;
 if (!y) { throw new Error('missing');
 } [1].map(() => { return;
 });
 });
`,
      'src/a.ts': `if (!x) { throw new Error('missing'); }`
    },
    count: 2
  },
  {
    name: 'rejects unbraced guard throws while allowing a final callback return',
    files: {
      'src/a.test.ts': `import { test } from '@study/testing';
 test.unit.stable('x', () => { if (!x) throw new Error('missing');
 return;
 });
`
    },
    count: 1
  },
  {
    name: 'tracks namespace and constant aliases while respecting shadowed Error and test bindings',
    files: {
      'src/aliases.test.ts': `import * as runner from 'vite-plus/test'; import { test } from '@study/testing';
      const check = test.unit.stable;
      check('alias', () => { if (!value) throw new Error('missing'); });
      runner.test.each([1])('namespace', () => { if (!value) return; });
      function helper(test) { test.unit.stable('local', () => { if (!value) return; }); }
      test.unit.stable('shadowed Error', () => { class Error {} if (!value) throw new Error(); });`
    },
    count: 2
  },
  {
    name: 'preserves deliberate callback failures, helpers, and non-guard branches',
    files: {
      'src/callbacks.test.ts': `import { test } from '@study/testing';
      test.unit.stable('rollback', () => { transaction(() => { throw new Error('rollback'); }); });
      test.unit.stable('helper', () => { function helper() { if (!value) return; } helper(); });
      test.unit.stable('branch', () => { if (mode) { record(); throw new Error('injected'); } });
      test.unit.stable('done', () => { return; });`
    },
    count: 0
  }
])('$name', async ({ files, count }, { assert: assertions }) => {
  const assert: test.Assert = assertions;

  const diagnostics = await lintRule({ assert }, 'test-guard-assertions', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});

test.unit.stable(
  'preserves browser journey layout failure guards',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'test-guard-assertions', {
      'apps/client/test/e2e/empty-note.test.ts': `import { test } from '@study/testing';
      test.unit.stable('empty note', () => { if (!top) throw new Error('Saved note has no layout box'); });`
    });

    expect(diagnostics).toHaveLength(0);
  }
);
