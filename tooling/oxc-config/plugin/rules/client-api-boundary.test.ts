import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('client modules use public schemas and reach the server through lib/api', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'client-api-boundary', {
    'packages/client/src/lib/api/index.ts': `import { createORPCClient } from '@orpc/client';
import { createStudyClient } from '@study/server/api';
export const client = [createORPCClient, createStudyClient];`,
    'packages/client/src/pages/notes/good.tsx': `import { orpc } from '#client/lib/api/index.ts';
import { noteSchema } from '@study/server/api';
export const edges = [orpc, noteSchema];`,
    'packages/client/src/pages/notes/orpc.tsx': "export * from '@orpc/client';",
    'packages/client/src/pages/notes/server.tsx': "export * from '@study/server/testing';",
    'packages/client/src/pages/notes/factory.tsx':
      "import { createStudyClient } from '@study/server/api';\nexport const edges = [createStudyClient];",
    'packages/client/src/pages/notes/link.tsx':
      "export { createStudyLink as rpcLink } from '@study/server/api';",
    'packages/client/src/pages/notes/types.tsx':
      "import type { StudyClient } from '@study/server/api';",
    'packages/client/src/pages/notes/namespace.tsx': "import * as api from '@study/server/api';",
    'packages/client/src/pages/notes/lazy.tsx':
      "export const lazy = () => import('@study/server/api');",
    'packages/client/src/pages/notes/all.tsx': "export * from '@study/server/api';",
    'packages/client/src/pages/notes/relative.tsx':
      "export * from '../../../../server/src/rpc.ts';",
    'packages/client/src/pages/notes/reach.tsx': "export * from '../../../../server/src/main.ts';"
  });

  expect(paths).toEqual([
    'packages/client/src/pages/notes/all.tsx',
    'packages/client/src/pages/notes/factory.tsx',
    'packages/client/src/pages/notes/lazy.tsx',
    'packages/client/src/pages/notes/link.tsx',
    'packages/client/src/pages/notes/namespace.tsx',
    'packages/client/src/pages/notes/orpc.tsx',
    'packages/client/src/pages/notes/reach.tsx',
    'packages/client/src/pages/notes/relative.tsx',
    'packages/client/src/pages/notes/server.tsx'
  ]);
});

test('client code uses TanStack Query hooks directly instead of local wrappers', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'client-api-boundary', {
    'packages/client/src/pages/notes/good.tsx': `import { useMutation, useQuery } from '@tanstack/react-query';
import { notesQuery } from '#client/lib/api/index.ts';
export const hooks = [useQuery(notesQuery), useMutation];`,
    'packages/client/src/lib/api/re-export.ts': "export { useQuery } from '@tanstack/react-query';",
    'packages/client/src/lib/api/hooks.ts': 'export function useQuery(options) { return options; }',
    'packages/client/src/pages/notes/wrapper.tsx':
      'export const useMutation = (options) => options;',
    'packages/client/src/pages/notes/core.tsx':
      "import { QueryClient } from '@tanstack/query-core';"
  });

  expect(paths).toEqual([
    'packages/client/src/lib/api/hooks.ts',
    'packages/client/src/pages/notes/core.tsx',
    'packages/client/src/pages/notes/wrapper.tsx'
  ]);
});

test('only the client test setup imports the shared runner policy directly', async ({
  assert,
  expect
}) => {
  const paths = await lintRulePaths({ assert }, 'client-api-boundary', {
    'packages/client/src/test/setup.ts': `import { testPolicy } from '@study/server/testing/support';
import { spawnScopedProcess } from '@study/server/testing/support';`,
    'packages/client/src/pages/notes/run.ts':
      "import { testPolicy } from '@study/server/testing/support';"
  });

  expect(paths).toEqual([
    'packages/client/src/pages/notes/run.ts',
    'packages/client/src/test/setup.ts'
  ]);
});
