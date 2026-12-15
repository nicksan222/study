import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('apps declare their build and backend in two files that only they own', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'app-backend', {
    'apps/desktop/vite.config.ts': `
      import { studyApp } from '@study/client/vite';
      export default studyApp(import.meta.url);
    `,
    'apps/desktop/backend.ts': `
      import { remote } from '@study/client/backend';
      export default remote(async () => location.origin);
    `,
    'apps/saas/vite.config.ts': `
      import { studyApp } from '@study/client/vite';
      import pwa from 'vite-plugin-pwa';
      export default studyApp(import.meta.url, { plugins: [pwa()], server: { port: 5174 } });
    `,
    'apps/web/vite.config.ts': `
      import { studyApp } from '@study/client/vite';
      const options = { server: { port: 5175 } };
      export default studyApp(import.meta.url, options);
    `,
    'apps/web/backend.ts': `
      import { remote } from '@study/client/backend';
      export default remote('https://study.example');
    `,
    'apps/saas/backend.ts': `
      import { remote } from '@study/client/backend';
      const backend = remote('https://study.example');
      export default { link: backend.link };
    `,
    'apps/landing/vite.config.ts': 'export default {};',
    'packages/client/src/main.tsx': "import backend from 'study:backend';",
    'packages/client/src/routes/notes.tsx': `
      import backend from 'study:backend';
      import { remote } from '@study/client/backend';
    `
  });

  expect(paths).toEqual([
    'apps/saas/backend.ts',
    'apps/web/vite.config.ts',
    'packages/client/src/routes/notes.tsx',
    'packages/client/src/routes/notes.tsx'
  ]);
});
