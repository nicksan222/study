import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { runtimeFamily } from '../forbidden-package-policy.ts';
import { lintRule } from '../test/utils.ts';

test('every workspace rejects functional runtime and decorator validation packages', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'forbidden-packages',
    {
      'tooling/scripts/development/generate-theme-css.ts':
        "import { readTheme } from '@study/server/theme-css';",
      'packages/server/src/pages/pages.service.ts':
        "import { readTheme } from '@study/server/theme-css';",
      'tooling/scripts/seed/harnesses/notes.ts':
        "import { notes } from '@study/server/testing/seed';",
      'packages/client/src/features/notes/view.ts':
        "import { notes } from '@study/server/testing/seed';",
      'packages/client/src/lib/api/client.ts': [
        `import { Runtime } from '${runtimeFamily}';`,
        `import * as Platform from '@${runtimeFamily}/platform-bun';`
      ].join('\n'),
      'packages/server/src/notes/notes.service.ts': [
        "import { IsString } from 'class-validator';",
        "import { plainToInstance } from 'class-transformer';",
        "import { z } from 'zod';"
      ].join('\n'),
      'packages/server/src/notes/notes.contract.ts': [
        `export const lazy = () => import('${runtimeFamily}/Schema');`,
        `export const runtime = require('${runtimeFamily}');`,
        `export * from '${runtimeFamily}-ish';`
      ].join('\n')
    },
    true
  );

  expect(
    diagnostics.map(({ filename, message }) => `${filename.split('/').at(-1)}: ${message}`).sort()
  ).toEqual([
    'client.ts: Use NestJS providers, promises and Bun APIs; do not import this package.',
    'client.ts: Use NestJS providers, promises and Bun APIs; do not import this package.',
    'notes.contract.ts: Use NestJS providers, promises and Bun APIs; do not import this package.',
    'notes.contract.ts: Use NestJS providers, promises and Bun APIs; do not import this package.',
    'notes.service.ts: Validate with Zod schemas from @study/server/api; do not import this package.',
    'notes.service.ts: Validate with Zod schemas from @study/server/api; do not import this package.',
    'pages.service.ts: Only the theme CSS generator imports the database theme reader.',
    'view.ts: Only database seed scripts import the server seed fixture.'
  ]);
});
