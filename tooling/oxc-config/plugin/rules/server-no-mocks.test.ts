import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { assertDiagnostics, lintFiles, lintRule } from '../test/utils.ts';

const message =
  'Server tests must use real dependencies, not mock APIs or fabricated database contexts.';

test('server tests reject mock module access and fabricated database contexts', async ({
  assert: assertions,
  expect
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'server-no-mocks', {
    'test/node-dynamic.ts': "const runner = import('node:test');\n",
    'test/dynamic.ts': "const mock = import('jest-mock');\n",
    'test/cast.ts': `import type { DbTransaction as Context } from '../src/core/database/index.ts';

const fake = {} as unknown as Context;

`,
    'test/db-alias.ts':
      "import type { Db as Database } from '../src/core/database/index.ts';\nconst fake = {} as Database;\n",
    'test/namespace-cast.ts':
      "import type * as database from '../src/core/database/index.ts';\nconst fake = {} as database.DbTransaction;\n",
    'test/core-alias.ts':
      "import type { Transaction } from '#core/database/database.service';\nconst fake = {} as Transaction;\n",
    'test/core-namespace.ts':
      "import type * as database from '#core/database/index';\nconst fake = {} as database.DbTransaction;\n",
    'test/db-namespace.ts':
      "import type * as database from '../src/core/database/index.ts';\nconst fake = {} as database.Db;\n",
    'test/relative.ts': `import type { DatabaseService as Database } from '../src/core/database/database.service.ts';

const fake = {} as Database;

`,
    'test/other-type.ts': "import type { App } from './unrelated.ts';\nconst value = {} as App;\n",
    'test/shadow.ts': `import type { Db } from '../src/core/database/index.ts';

function example() { type Db = { name: string };
 return {} as Db;
 }
`,
    'test/local-type.ts': 'type App = { name: string };\nconst value = {} as App;\n',
    'test/good.ts': `import { test } from 'vite-plus/test';

import { createTestDatabase } from './database/test-database.ts';

const db = createTestDatabase();

`,
    'src/notes/notes.service.ts': "import * as vitest from 'vitest';\n"
  });

  assertDiagnostics({ assert, expect }, 'server-no-mocks', diagnostics, [
    ['test/node-dynamic.ts', message],
    ['test/dynamic.ts', message],
    ['test/cast.ts', message],
    ['test/db-alias.ts', message],
    ['test/namespace-cast.ts', message],
    ['test/core-alias.ts', message],
    ['test/core-namespace.ts', message],
    ['test/db-namespace.ts', message],
    ['test/relative.ts', message]
  ]);
});

test('allows assertion exports while rejecting mock exports in production config', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintFiles(
    { assert },
    {
      'test/testing/assertions.ts': "export { assert, expect } from 'vite-plus/test';",
      'test/testing/mock-export.ts': "export { vi as mocking } from 'vite-plus/test';",
      'test/testing/mock-namespace.ts':
        "import * as runner from 'vite-plus/test'; export { runner };"
    }
  );

  assert.ok(!diagnostics.some(({ filename }) => filename.endsWith('/assertions.ts')));

  for (const file of ['mock-export.ts', 'mock-namespace.ts'])
    assert.ok(
      diagnostics.some(
        ({ filename, code }) =>
          filename.endsWith('/' + file) && code.includes('no-restricted-imports')
      )
    );
});
