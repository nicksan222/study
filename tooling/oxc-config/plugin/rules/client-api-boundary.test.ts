import { test } from '@study/testing';

import { lintRulePaths } from '../test/utils.ts';

test.unit.stable(
  'client modules reach the server only through lib/api',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'client-api-boundary', {
      'apps/client/src/lib/api/rpc.ts': `import { createORPCClient } from '@orpc/client';
import { createStudyClient } from '@study/contracts';
export const client = [createORPCClient, createStudyClient];`,
      'apps/client/src/pages/notes/good.tsx': `import { rpc } from '#client/lib/api/rpc.ts';
import { noteSchema } from '@study/contracts';
export const edges = [rpc, noteSchema];`,
      'apps/client/src/pages/notes/orpc.tsx': "export * from '@orpc/client';",
      'apps/client/src/pages/notes/server.tsx': "export * from '@study/server/testing';",
      'apps/client/src/pages/notes/factory.tsx':
        "import { createStudyClient } from '@study/contracts';\nexport const edges = [createStudyClient];",
      'apps/client/src/pages/notes/transport.tsx':
        "export * from '#client/lib/study-client/notes';",
      'apps/client/src/pages/notes/relative.tsx': "export * from '../../lib/study-client/rpc.ts';",
      'apps/client/src/pages/notes/reach.tsx': "export * from '../../../../server/src/main.ts';"
    });

    expect(paths).toEqual([
      'apps/client/src/pages/notes/factory.tsx',
      'apps/client/src/pages/notes/orpc.tsx',
      'apps/client/src/pages/notes/reach.tsx',
      'apps/client/src/pages/notes/relative.tsx',
      'apps/client/src/pages/notes/server.tsx',
      'apps/client/src/pages/notes/transport.tsx'
    ]);
  }
);

test.unit.stable(
  'client code uses TanStack Query hooks directly instead of local wrappers',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'client-api-boundary', {
      'apps/client/src/pages/notes/good.tsx': `import { useMutation, useQuery } from '@tanstack/react-query';
import { notesQuery } from '#client/lib/api/rpc.ts';
export const hooks = [useQuery(notesQuery), useMutation];`,
      'apps/client/src/lib/api/re-export.ts': "export { useQuery } from '@tanstack/react-query';",
      'apps/client/src/lib/api/hooks.ts':
        'export function useQuery(options) { return options; }',
      'apps/client/src/pages/notes/wrapper.tsx':
        'export const useMutation = (options) => options;',
      'apps/client/src/pages/notes/core.tsx': "import { QueryClient } from '@tanstack/query-core';"
    });

    expect(paths).toEqual([
      'apps/client/src/lib/api/hooks.ts',
      'apps/client/src/pages/notes/core.tsx',
      'apps/client/src/pages/notes/wrapper.tsx'
    ]);
  }
);
