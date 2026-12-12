import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('library and practice routes declare loading and search dependencies', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'web-router-loaders',
    {
      'packages/client/src/routes/MediaList.tsx': `
        import { createFileRoute as route } from '@tanstack/react-router';
        export const Route = route('/MediaList')({ staticData: { section: 'library' }, component: Page });
      `,
      'packages/client/src/routes/Practice.tsx': `
        import { createFileRoute } from '@tanstack/react-router';
        export const Route = createFileRoute('/Practice')({
          staticData: { section: 'practice' },
          loader: load,
          component: Page
        });
      `
    },
    true
  );

  assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
});

test('allows loaded routes, redirects, and pages without data requirements', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  expect(
    await lintRule(
      { assert },
      'web-router-loaders',
      {
        'packages/client/src/routes/MediaList.tsx': `
        import { createFileRoute } from '@tanstack/react-router';
        export const Route = createFileRoute('/MediaList')({
          staticData: { section: 'library' },
          loaderDeps: deps,
          loader: load,
          component: Page
        });
      `,
        'packages/client/src/routes/index.tsx': `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ beforeLoad: redirect });`,
        'packages/client/src/routes/Help.tsx': `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/Help')({ component: Page });`
      },
      true
    )
  ).toStrictEqual([]);
});

test('canonical Material browse and read routes retain loader requirements', async ({
  assert: assertions,
  expect
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'web-router-loaders',
    {
      'packages/client/src/routes/library.tsx': `
        import { createFileRoute } from '@tanstack/react-router';
        export const Route = createFileRoute('/library')({
          staticData: { section: 'library' },
          component: LibraryPage
        });
      `,
      'packages/client/src/routes/materials.$materialId.tsx': `
        import { createFileRoute } from '@tanstack/react-router';
        export const Route = createFileRoute('/materials/$materialId')({
          staticData: { section: 'library' },
          beforeLoad: validate,
          loader: load,
          component: ReaderPage
        });
      `
    },
    true
  );

  assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  expect(
    await lintRule(
      { assert },
      'web-router-loaders',
      {
        'packages/client/src/routes/library.tsx': `
        import { createFileRoute } from '@tanstack/react-router';
        export const Route = createFileRoute('/library')({
          staticData: { section: 'library' },
          loaderDeps: ({ search }) => ({ project: search.project }),
          loader: load,
          component: LibraryPage
        });
      `,
        'packages/client/src/routes/materials.$materialId.tsx': `
        import { createFileRoute } from '@tanstack/react-router';
        export const Route = createFileRoute('/materials/$materialId')({
          staticData: { section: 'library' },
          loaderDeps: deps,
          beforeLoad: validate,
          loader: load,
          component: ReaderPage
        });
      `
      },
      true
    )
  ).toStrictEqual([]);
});
