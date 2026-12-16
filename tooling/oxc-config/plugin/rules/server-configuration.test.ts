import { test } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('only main.ts and core configuration import @study/env', async ({ expect, assert }) => {
  const source = `import { optionalEnvironment } from '@study/env';
export const port = optionalEnvironment('STUDY_DATABASE');`;

  expect(
    await lintRulePaths({ assert }, 'server-configuration', {
      'packages/server/src/main.ts': source,
      'packages/server/src/core/config/study-options.ts': source,
      'packages/server/src/notes/notes.service.ts': source,
      'packages/server/src/core/workflows/testing/open-core-app.ts':
        "export { optionalEnvironment } from '@study/env';",
      'packages/server/test/live.spec.ts': "export const env = await import('@study/env');",
      'packages/client/src/lib/api/client.ts': source
    })
  ).toEqual([
    'packages/server/src/core/workflows/testing/open-core-app.ts',
    'packages/server/src/notes/notes.service.ts',
    'packages/server/test/live.spec.ts'
  ]);
});
