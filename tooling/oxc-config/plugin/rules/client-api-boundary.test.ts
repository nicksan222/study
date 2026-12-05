import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('client modules use public schemas and reach the server through lib/api', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'client-api-boundary', {
    'apps/client/src/lib/api/index.ts': `import { createORPCClient } from '@orpc/client';
import { createStudyClient } from '@study/server/api';
export const client = [createORPCClient, createStudyClient];`,
    'apps/client/src/pages/notes/good.tsx': `import { orpc } from '#client/lib/api/index.ts';
import { noteSchema } from '@study/server/api';
export const edges = [orpc, noteSchema];`,
    'apps/client/src/pages/notes/orpc.tsx': "export * from '@orpc/client';",
    'apps/client/src/pages/notes/server.tsx': "export * from '@study/server/testing';",
    'apps/client/src/pages/notes/factory.tsx':
      "import { createStudyClient } from '@study/server/api';\nexport const edges = [createStudyClient];",
    'apps/client/src/pages/notes/link.tsx':
      "export { createStudyLink as rpcLink } from '@study/server/api';",
    'apps/client/src/pages/notes/types.tsx':
      "import type { StudyClient } from '@study/server/api';",
    'apps/client/src/pages/notes/namespace.tsx': "import * as api from '@study/server/api';",
    'apps/client/src/pages/notes/lazy.tsx':
      "export const lazy = () => import('@study/server/api');",
    'apps/client/src/pages/notes/all.tsx': "export * from '@study/server/api';",
    'apps/client/src/pages/notes/relative.tsx': "export * from '../../../../server/src/rpc.ts';",
    'apps/client/src/pages/notes/reach.tsx': "export * from '../../../../server/src/main.ts';"
  });

  expect(paths).toEqual([
    'apps/client/src/pages/notes/all.tsx',
    'apps/client/src/pages/notes/factory.tsx',
    'apps/client/src/pages/notes/lazy.tsx',
    'apps/client/src/pages/notes/link.tsx',
    'apps/client/src/pages/notes/namespace.tsx',
    'apps/client/src/pages/notes/orpc.tsx',
    'apps/client/src/pages/notes/reach.tsx',
    'apps/client/src/pages/notes/relative.tsx',
    'apps/client/src/pages/notes/server.tsx'
  ]);
});

test('client code uses TanStack Query hooks directly instead of local wrappers', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'client-api-boundary', {
    'apps/client/src/pages/notes/good.tsx': `import { useMutation, useQuery } from '@tanstack/react-query';
import { notesQuery } from '#client/lib/api/index.ts';
export const hooks = [useQuery(notesQuery), useMutation];`,
    'apps/client/src/lib/api/re-export.ts': "export { useQuery } from '@tanstack/react-query';",
    'apps/client/src/lib/api/hooks.ts': 'export function useQuery(options) { return options; }',
    'apps/client/src/pages/notes/wrapper.tsx': 'export const useMutation = (options) => options;',
    'apps/client/src/pages/notes/core.tsx': "import { QueryClient } from '@tanstack/query-core';"
  });

  expect(paths).toEqual([
    'apps/client/src/lib/api/hooks.ts',
    'apps/client/src/pages/notes/core.tsx',
    'apps/client/src/pages/notes/wrapper.tsx'
  ]);
});

test('only the client test setup imports the shared runner policy directly', async ({
  assert,
  expect
}) => {
  const paths = await lintRulePaths({ assert }, 'client-api-boundary', {
    'apps/client/src/test/setup.ts': `import { testPolicy } from '@study/server/testing/support';
import { spawnScopedProcess } from '@study/server/testing/support';`,
    'apps/client/src/pages/notes/run.ts':
      "import { testPolicy } from '@study/server/testing/support';"
  });

  expect(paths).toEqual(['apps/client/src/pages/notes/run.ts', 'apps/client/src/test/setup.ts']);
});
